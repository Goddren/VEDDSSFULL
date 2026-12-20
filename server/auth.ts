import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { User as SelectUser } from "@shared/schema";
import { veddTokenService } from "./services/vedd-token-service";
import {
  ssoHubLoginEnabled,
  validateSsoParams,
  createSsoCode,
  consumeSsoCode,
  verifyPkceS256,
  ssoExchangeThrottled,
  SSO_HUB_ORIGIN,
  type SsoAuthorizeParams,
} from "./services/sso-login";
import { fireConversionHook } from "./veddConversionHook";
import { sendWelcomeEmail, sendPasswordResetEmail } from "./email";
import { recordSignupAttribution, touchLastLogin } from "./services/campaign-tracking";
import { parseAttributionFromSearch, sanitizeAttribution } from "@shared/campaign-tracking";
import jwt from "jsonwebtoken";

declare global {
  namespace Express {
    interface User extends SelectUser {}
  }
}

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(supplied: string, stored: string) {
  const [hashed, salt] = stored.split(".");
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

export function setupAuth(app: Express) {
  const sessionSettings: session.SessionOptions = {
    store: storage.sessionStore,
    secret: process.env.SESSION_SECRET || 'trading-chart-app-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    }
  };

  app.set("trust proxy", 1);
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy(async (username, password, done) => {
      try {
        console.log(`[AUTH] Login attempt for username: ${username}`);
        const user = await storage.getUserByUsername(username);
        if (!user) {
          console.log(`[AUTH] User not found: ${username}`);
          return done(null, false);
        }
        const match = await comparePasswords(password, user.password);
        console.log(`[AUTH] Password match for ${username}: ${match}`);
        if (!match) {
          return done(null, false);
        }
        return done(null, user);
      } catch (error) {
        console.error(`[AUTH] Login error:`, error);
        return done(error);
      }
    }),
  );

  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: number, done) => {
    try {
      const user = await storage.getUser(id);
      done(null, user);
    } catch (error) {
      done(error);
    }
  });

  app.post("/api/register", async (req, res, next) => {
    try {
      const existingUser = await storage.getUserByUsername(req.body.username);
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: "Username already exists"
        });
      }

      const hashedPassword = await hashPassword(req.body.password);
      // Explicit field pick (Campaign Captain, Dec 20): the old spread let
      // any extra body key ride into the insert. Only profile fields are
      // client-settable; referral/attribution are handled below, and flags
      // like isAdmin can never be self-granted at signup.
      const user = await storage.createUser({
        username: req.body.username,
        email: req.body.email,
        fullName: req.body.fullName,
        profileImage: req.body.profileImage,
        password: hashedPassword,
      } as any);

      // Campaign Captain: first-touch signup source + last_login stamp.
      // Attribution arrives from the client's stored first touch; a direct
      // POST with UTM query params works too. Fail-open, never blocks signup.
      const attribution = sanitizeAttribution(
        req.body.attribution ?? parseAttributionFromSearch(
          new URLSearchParams(req.query as Record<string, string>), "/auth"));
      if (!attribution.ref && (req.body.referralCode || req.query.ref)) {
        attribution.ref = String(req.body.referralCode || req.query.ref);
      }
      recordSignupAttribution(user.id, attribution).catch(() => {});
      touchLastLogin(user.id).catch(() => {});

      // Handle referral code if provided during signup
      const refCode = req.body.referralCode || req.query.ref;
      let referrerIdForEvent: number | null = null;
      if (refCode) {
        try {
          const referrer = await storage.getUserByReferralCode(refCode as string);
          if (referrer && referrer.id !== user.id) {
            referrerIdForEvent = referrer.id;
            // Tag the new user as referred
            await storage.updateUser(user.id, { referredBy: referrer.id } as any);
            // Record the referral
            await storage.recordReferral(referrer.id, user.id);
            // Mark visit as signed up
            await storage.markReferralSignup(refCode as string, user.id);
            // Award +50 in-app credits to referrer immediately on signup
            await storage.addReferralCredits(referrer.id, 50);
            console.log(`[Referral] Awarded 50 credits to user ${referrer.id} for signup referral`);
            // Fire on-chain VEDD token transfer in background (50 VEDD)
            veddTokenService.enqueueReferralReward(referrer.id, 'referral_signup', 50).catch(() => {});
          }
        } catch (refErr) {
          console.error('[auth] Referral tracking error (non-fatal):', refErr);
        }
      }
      // Credit the exact event when they came from an event share link.
      if (req.body.referralEventSlug) {
        import('./services/event-attribution')
          .then((m) => m.recordEventSignup(user.id, req.body.referralEventSlug, referrerIdForEvent))
          .catch((e) => console.error('[auth] event attribution failed (non-fatal):', e?.message));
      }

      // Fire conversion webhook in background — records free-trial signup
      // in vedd_conversions for CRM attribution and ambassador commission tracking.
      fireConversionHook({
        signupEmail:   user.email || `${user.username}@veddbuild.internal`,
        username:      user.username,
        signupPlan:    'free_trial',
        revenueCents:  0,
        referralCode:  typeof refCode === 'string' ? refCode : undefined,
        webhookSource: 'veddbuild_signup',
      }).catch(() => {});

      // Send welcome email (non-blocking)
      sendWelcomeEmail(user.email || '', user.fullName || user.username).catch(() => {});

      req.login(user, (err) => {
        if (err) return next(err);
        // Omit password from response
        const { password, ...userWithoutPassword } = user;
        res.status(201).json({
          success: true,
          user: userWithoutPassword
        });
      });
    } catch (error) {
      console.error("Registration error:", error);
      res.status(500).json({
        success: false,
        message: "Error during registration"
      });
    }
  });

  app.post("/api/login", (req, res, next) => {
    passport.authenticate("local", (err: Error | null, user: SelectUser | false, info: { message: string }) => {
      if (err) return next(err);
      
      if (!user) {
        return res.status(401).json({
          success: false,
          message: info?.message || "Invalid username or password"
        });
      }
      
      req.login(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        touchLastLogin(user.id).catch(() => {});
        // Omit password from response
        const { password, ...userWithoutPassword } = user;
        res.json({
          success: true,
          user: userWithoutPassword
        });
      });
    })(req, res, next);
  });

  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.json({
        success: true,
        message: "Logged out successfully"
      });
    });
  });

  app.get("/api/user", (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated"
      });
    }

    // Omit password from response
    const { password, ...userWithoutPassword } = req.user as SelectUser;
    res.json({
      success: true,
      user: userWithoutPassword
    });
  });

  // ── SSO handoff for the Strategy Hub ("Sign in with your VEDD account") ──
  // The hub lives on another domain and cannot read this session cookie, so
  // it runs an authorization-code + PKCE flow against these two endpoints.
  // All of the security logic lives in server/services/sso-login.ts.
  app.get("/api/sso/authorize", (req, res) => {
    if (!ssoHubLoginEnabled()) {
      return res.status(404).json({ error: "not_found" });
    }

    const q = req.query as Record<string, string | undefined>;
    let params: SsoAuthorizeParams | null = null;

    if (q.code_challenge || q.client_id || q.redirect_uri) {
      // Fresh entry from the hub: validate strictly against the allowlist.
      params = validateSsoParams({
        clientId: q.client_id,
        redirectUri: q.redirect_uri,
        state: q.state,
        codeChallenge: q.code_challenge,
        codeChallengeMethod: q.code_challenge_method,
        responseType: q.response_type,
      });
      if (!params) {
        // Never redirect on a validation failure — that would be an open redirect.
        return res.status(400).json({ error: "invalid_request" });
      }
    } else {
      // Post-login bounce: the login page sends the browser back here with no
      // params; the validated params were stashed in the session pre-login.
      const stash = (req.session as any)?.ssoAuthorize as
        | SsoAuthorizeParams
        | undefined;
      if (stash) params = stash;
    }

    if (!params) {
      return res.status(400).json({ error: "invalid_request" });
    }

    if (!req.isAuthenticated()) {
      (req.session as any).ssoAuthorize = params;
      return res.redirect("/auth?sso=1");
    }

    delete (req.session as any).ssoAuthorize;
    const code = createSsoCode((req.user as SelectUser).id, params.codeChallenge);
    const target = new URL(params.redirectUri);
    target.searchParams.set("code", code);
    target.searchParams.set("state", params.state);
    return res.redirect(target.toString());
  });

  const ssoExchangeCors = (req: any, res: any) => {
    if (req.headers.origin === SSO_HUB_ORIGIN) {
      res.setHeader("Access-Control-Allow-Origin", SSO_HUB_ORIGIN);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
  };

  app.options("/api/sso/exchange", (req, res) => {
    ssoExchangeCors(req, res);
    return res.status(204).end();
  });

  app.post("/api/sso/exchange", async (req, res) => {
    ssoExchangeCors(req, res);
    if (!ssoHubLoginEnabled()) {
      return res.status(404).json({ error: "not_found" });
    }
    if (ssoExchangeThrottled(req.ip || "unknown")) {
      return res.status(429).json({ error: "temporarily_unavailable" });
    }
    const invalid = () => res.status(400).json({ error: "invalid_grant" });
    try {
      const code = typeof req.body?.code === "string" ? req.body.code : "";
      const verifier =
        typeof req.body?.code_verifier === "string" ? req.body.code_verifier : "";
      if (!code || !verifier) return invalid();

      // Consuming burns the code even if the PKCE check then fails.
      const record = consumeSsoCode(code);
      if (!record) return invalid();
      if (!verifyPkceS256(verifier, record.codeChallenge)) return invalid();

      const user = await storage.getUser(record.userId);
      if (!user) return invalid();

      return res.json({
        user: { id: user.id, username: user.username, email: user.email },
      });
    } catch (error) {
      console.error("[SSO] exchange error:", error);
      return invalid();
    }
  });

  // ── Password reset flow ───────────────────────────────────────────────────
  const JWT_SECRET = process.env.SESSION_SECRET || 'vedd-reset-secret';

  app.post("/api/forgot-password", async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    try {
      const user = await storage.getUserByEmail(email);
      // Always respond 200 to avoid email enumeration
      if (!user) return res.json({ message: "If that email exists, a reset link has been sent." });

      const token = jwt.sign({ userId: user.id, purpose: 'password-reset' }, JWT_SECRET, { expiresIn: '1h' });
      const baseUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5000';
      const resetLink = `${baseUrl}/reset-password?token=${token}`;

      sendPasswordResetEmail(user.email || email, resetLink).catch(() => {});
      res.json({ message: "If that email exists, a reset link has been sent." });
    } catch (err) {
      console.error('[Auth] forgot-password error:', err);
      res.status(500).json({ message: "Error sending reset email" });
    }
  });

  app.post("/api/reset-password", async (req, res) => {
    const { token, password } = req.body;
    if (!token || !password) return res.status(400).json({ message: "Token and password are required" });
    if (password.length < 6) return res.status(400).json({ message: "Password must be at least 6 characters" });

    try {
      const payload = jwt.verify(token, JWT_SECRET) as any;
      if (payload.purpose !== 'password-reset') throw new Error('Invalid token purpose');

      const hashed = await hashPassword(password);
      await storage.updateUser(payload.userId, { password: hashed } as any);
      res.json({ message: "Password updated successfully" });
    } catch (err: any) {
      const expired = err?.name === 'TokenExpiredError';
      res.status(400).json({ message: expired ? "Reset link has expired — please request a new one" : "Invalid or expired reset link" });
    }
  });

  // Update user profile
  app.patch("/api/user", async (req, res, next) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated"
      });
    }

    try {
      const userId = (req.user as SelectUser).id;
      const { fullName, email } = req.body;

      // Validate the input
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
          success: false,
          message: "Invalid email format"
        });
      }

      // Update the user in the database
      const updatedUser = await storage.updateUser(userId, { fullName, email });
      
      if (!updatedUser) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }

      // Omit password from response
      const { password, ...userWithoutPassword } = updatedUser;
      
      res.json({
        success: true,
        message: "Profile updated successfully",
        user: userWithoutPassword
      });
    } catch (error) {
      console.error("Profile update error:", error);
      res.status(500).json({
        success: false,
        message: "Error updating profile"
      });
    }
  });

  // Update password
  app.post("/api/user/change-password", async (req, res, next) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated"
      });
    }

    try {
      const { currentPassword, newPassword } = req.body;
      const user = req.user as SelectUser;

      // Validate the input
      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({
          success: false,
          message: "New password must be at least 6 characters"
        });
      }

      // Verify current password
      if (!(await comparePasswords(currentPassword, user.password))) {
        return res.status(400).json({
          success: false,
          message: "Current password is incorrect"
        });
      }

      // Hash new password
      const hashedPassword = await hashPassword(newPassword);
      
      // Update the user's password in the database
      const updatedUser = await storage.updateUserPassword(user.id, hashedPassword);
      
      if (!updatedUser) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }
      
      res.json({
        success: true,
        message: "Password changed successfully"
      });
    } catch (error) {
      console.error("Password change error:", error);
      res.status(500).json({
        success: false,
        message: "Error changing password"
      });
    }
  });
}