import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import { nanoid } from "nanoid";
import { SERVER_START_VERSION } from "./version";
import { injectBlogSeoMeta } from "./services/blog-seo";
import { injectShareSeoMeta } from "./services/share-seo";

const viteLogger = createLogger();
// stable version stamp set once at server start — prevents Vite HMR infinite reload loop
const TEMPLATE_VERSION = nanoid();

/* ─── /join social-card meta (Dec 4, 2026) ───────────────────────────────
   Same pattern as injectBlogSeoMeta (services/blog-seo.ts), for the one
   URL the ambassador share flow sends: /join?ref=CODE. The shared link
   has to sell the click before it is ever opened, and unfurl bots never
   run the SPA — so the static HTML for /join carries the quiz hook as
   its title/description and the designed og-join.png (client/public,
   rendered text on the cream/red DNA) as its card image. Static copy,
   no DB read, no per-ref personalization (the card is the same honest
   pitch for every recipient). Lives here rather than in a new service
   file: it is part of how this module serves HTML. */
const JOIN_OG = {
  title: "Are you VEDDed? Let's find out. | VEDD AI Trading Vault",
  description:
    "Watch AI trading engines practice-trade live — real prices, pretend money. Start free, learn the words, follow the Path.",
  url: "https://veddbuild.com/join",
  image: "https://veddbuild.com/og-join.png",
};

function injectJoinSeoMeta(html: string, url: string): string {
  if (!/^\/join(\?|$)/.test(url)) return html;
  let out = html;
  out = out.replace(/<title>.*?<\/title>/, `<title>${JOIN_OG.title}</title>`);
  out = out.replace(/<meta name="description" content=".*?"\s*\/>/, `<meta name="description" content="${JOIN_OG.description}" />`);
  out = out.replace(/<link rel="canonical" href=".*?"\s*\/>/, `<link rel="canonical" href="${JOIN_OG.url}" />`);
  out = out.replace(/<meta property="og:url" content=".*?"\s*\/>/, `<meta property="og:url" content="${JOIN_OG.url}" />`);
  out = out.replace(/<meta property="og:title" content=".*?"\s*\/>/, `<meta property="og:title" content="${JOIN_OG.title}" />`);
  out = out.replace(/<meta property="og:description" content=".*?"\s*\/>/, `<meta property="og:description" content="${JOIN_OG.description}" />`);
  out = out.replace(/<meta property="og:image" content=".*?"\s*\/>/, `<meta property="og:image" content="${JOIN_OG.image}" />`);
  out = out.replace(/<meta name="twitter:url" content=".*?"\s*\/>/, `<meta name="twitter:url" content="${JOIN_OG.url}" />`);
  out = out.replace(/<meta name="twitter:title" content=".*?"\s*\/>/, `<meta name="twitter:title" content="${JOIN_OG.title}" />`);
  out = out.replace(/<meta name="twitter:description" content=".*?"\s*\/>/, `<meta name="twitter:description" content="${JOIN_OG.description}" />`);
  out = out.replace(/<meta name="twitter:image" content=".*?"\s*\/>/, `<meta name="twitter:image" content="${JOIN_OG.image}" />`);
  return out;
}

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: false,
    allowedHosts: true,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        // process.exit(1) removed — crashes server on transient esbuild errors locally
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    // Unmatched /api/* requests must never fall through to the SPA HTML —
    // a caller with a wrong/misconfigured path (e.g. an MT5 EA pointed at a
    // stale URL) would otherwise get a false-positive HTTP 200 with no way
    // to detect the misconfiguration.
    if (url.startsWith("/api/")) {
      return res.status(404).json({ error: "Not found", path: url });
    }

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${TEMPLATE_VERSION}"`,
      );
      let page = await vite.transformIndexHtml(url, template);
      page = await injectBlogSeoMeta(page, url);
      page = injectJoinSeoMeta(page, url);
      page = await injectShareSeoMeta(page, url);
      res.status(200).set({
        "Content-Type": "text/html",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath = path.resolve(import.meta.dirname, "..", "dist", "public");
  console.log(`[serveStatic] Looking for dist at: ${distPath} — exists: ${fs.existsSync(distPath)}`);

  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // Serve static assets: hashed filenames (JS/CSS/images) can be cached
  // forever; HTML and sw.js must never be cached so mobile always gets the latest entry.
  app.use(express.static(distPath, {
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) {
        // Never cache HTML — ensures mobile picks up new JS chunks immediately
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
      } else if (filePath.endsWith("sw.js") || filePath.endsWith("service-worker.js")) {
        // CRITICAL: service worker must never be HTTP-cached — browser must always
        // re-fetch it to detect version changes. If sw.js is cached, cache busting
        // never fires and mobile stays on the old build indefinitely.
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        res.setHeader("Service-Worker-Allowed", "/");
      } else if (/\.[0-9a-f]{8,}\.(js|css|woff2?|ttf|svg|png|jpg|webp)$/i.test(filePath)) {
        // Content-hashed assets are immutable — cache forever
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }));

  // Fallback: serve index.html for all SPA routes — never cached.
  // We read the file and inject an inline version-check script so the
  // browser can detect new deploys and nuke stale SW caches even when
  // the old service worker is still serving old JS bundles.
  const indexPath = path.resolve(distPath, "index.html");

  // Inline script (no external deps — runs before any bundle loads):
  // • reads vedd-build-version from localStorage
  // • compares with the version stamped at server start
  // • if mismatch: unregisters all SWs, clears all caches, hard-reloads
  const versionScript = `<script>
(function(){
  try{
    var v='${SERVER_START_VERSION}';
    var k='vedd-build-version';
    var stored=localStorage.getItem(k);
    if(stored&&stored!==v){
      localStorage.setItem(k,v);
      var done=function(){location.href=location.href.split('?')[0]+'?v='+v;};
      if('serviceWorker' in navigator){
        navigator.serviceWorker.getRegistrations().then(function(rs){
          return Promise.all(rs.map(function(r){return r.unregister();}));
        }).then(function(){
          return 'caches' in window ? caches.keys().then(function(ks){
            return Promise.all(ks.map(function(k){return caches.delete(k);}));
          }) : null;
        }).then(done).catch(done);
      } else { done(); }
    } else {
      localStorage.setItem(k,v);
    }
  }catch(e){}
})();
</script>`;

  app.use("*", async (req, res) => {
    // Unmatched /api/* requests must never fall through to the SPA HTML —
    // a caller with a wrong/misconfigured path (e.g. an MT5 EA pointed at a
    // stale URL) would otherwise get a false-positive HTTP 200 with no way
    // to detect the misconfiguration.
    if (req.originalUrl.startsWith("/api/")) {
      return res.status(404).json({ error: "Not found", path: req.originalUrl });
    }
    try {
      res.set({
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
        "Content-Type": "text/html; charset=utf-8",
      });
      let html = await fs.promises.readFile(indexPath, "utf-8");
      html = await injectBlogSeoMeta(html, req.originalUrl);
      html = injectJoinSeoMeta(html, req.originalUrl);
      html = await injectShareSeoMeta(html, req.originalUrl);
      // Inject version check as the very first thing inside <head>
      html = html.replace("<head>", "<head>" + versionScript);
      res.send(html);
    } catch {
      // File missing — send a minimal reload page
      res.send(`<!DOCTYPE html><html><head>${versionScript}</head><body><script>setTimeout(function(){location.reload()},2000)</script></body></html>`);
    }
  });
}
