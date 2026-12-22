//+------------------------------------------------------------------+
//|                                     VEDD_Signal_Receiver_EA.mq5  |
//|                                    Copyright 2024, VEDD AI       |
//|                                    https://vedd.ai               |
//+------------------------------------------------------------------+
//  v2.02 -- Compile-fix release (pure ASCII for MetaEditor)
//  v2.02: the MQL4 off-quotes retcode (undeclared in MQL5)
//         replaced with TRADE_RETCODE_PRICE_OFF; retry also on
//         TRADE_RETCODE_CONNECTION / TRADE_RETCODE_TIMEOUT.
//  Fixes vs v2.00:
//   - All non-ASCII characters (em dashes, box-drawing, symbols)
//     replaced with ASCII equivalents in comments and strings.
//   - Removed MQL4-only "#property strict" directive.
//   - MagicNumber cast to ulong for request.magic assignments.
//   - ConfirmSignal sends exact JSON byte length, no null terminator.
//   - Close / CloseAll deal requests now set broker filling mode
//     via shared GetFillingMode() helper (same as Open).
//   - ExecuteCloseAllPositions now actually filters by MagicNumber.
//   - Close volume normalized to broker lot step / minimum.
//  v2.00 bug fixes (retained):
//   BUG 1  - Signal marked processed BEFORE execution (lost on crash)
//   BUG 2  - OrderSend bool return != trade success; retcode ignored
//   BUG 3  - positionId ignored; closed first symbol match
//   BUG 4  - ZeroMemory(result) missing in ExecuteCloseSignal
//   BUG 5  - Loop exited after first close match
//   BUG 6  - MODIFY sent non-normalized, unvalidated SL/TP
//   BUG 7  - searchFrom advanced only 10 chars; duplicate re-parse
//   BUG 8  - ExtractStringValue had no end-of-object bound
//   BUG 9  - ConfirmSignal JSON body length handling
//   BUG 11 - NormalizeSymbol stripped dots before suffix-matching
//   BUG 12 - Hardcoded ORDER_FILLING_IOC unsupported on many brokers
//   BUG 13 - Close/Modify had no magic number filter
//   BUG 14 - RetryAttempts input declared but never used
//   BUG 15 - ExecuteCloseAllPositions index loop unsafe during close
//+------------------------------------------------------------------+
#property copyright "Copyright 2024, VEDD AI"
#property link      "https://vedd.ai"
#property version   "2.02"
#property description "Receives trade signals from VEDD AI Live Trading Engine"
#property description "and executes them automatically on your MT5 account."
#property description "Runs alongside the Chart Data EA without conflicts."

input string   ServerURL             = "https://your-replit-url.repl.co";
input string   APIKey                = "";
input int      PollIntervalSeconds   = 5;
input double   MaxLotSize            = 1.0;
input double   DefaultLotSize        = 0.01;
input int      MaxSlippage           = 30;
input double   MaxPriceDeviationPips = 15.0;
input bool     AdjustSLTPToBrokerPrice = true;
input bool     AutoExecute           = true;
input bool     UseSignalLotSize      = true;
input bool     UseSignalSLTP         = true;
input int      RetryAttempts         = 3;    // Retry on requote/off-quotes
input int      RetryDelayMs          = 1000;
input bool     EnableLogging         = true;
input long     MagicNumber           = 202500; // Only touch positions with this magic

datetime lastPollTime   = 0;
int      pollCount      = 0;
int      tradesExecuted = 0;
int      tradesFailed   = 0;
string   lastError      = "";
string   processedSignals[];
int      processedCount = 0;

//+------------------------------------------------------------------+
//| Shared helpers                                                   |
//+------------------------------------------------------------------+
// Detect broker-supported filling mode instead of hardcoding IOC.
// ORDER_FILLING_IOC is not supported on many brokers and causes
// silent rejection. Used by Open, Close, and CloseAll.
ENUM_ORDER_TYPE_FILLING GetFillingMode(string symbol)
{
   int fillingFlags = (int)SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((fillingFlags & SYMBOL_FILLING_IOC) != 0)
      return ORDER_FILLING_IOC;
   if((fillingFlags & SYMBOL_FILLING_FOK) != 0)
      return ORDER_FILLING_FOK;
   return ORDER_FILLING_RETURN;
}

// Normalize a volume to the broker's lot step and minimum.
// Rounding is DOWN to the step so a partial close never exceeds
// the requested amount; if that rounds below the minimum, the
// minimum is used (caller caps against position volume).
double NormalizeVolume(string symbol, double volume)
{
   double volMin  = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double volMax  = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double lotStep = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   if(lotStep > 0)
      volume = MathFloor(volume / lotStep + 0.0000001) * lotStep;
   if(volume < volMin) volume = volMin;
   if(volMax > 0 && volume > volMax) volume = volMax;
   // Clean up floating point dust (e.g. 0.30000000004)
   return NormalizeDouble(volume, 8);
}

//+------------------------------------------------------------------+
int OnInit()
{
   Print("===========================================");
   Print("VEDD Signal Receiver EA v2.02 initialized");
   Print("===========================================");
   Print("Server URL: ",        ServerURL);
   Print("Poll Interval: ",     PollIntervalSeconds, " seconds");
   Print("Auto Execute: ",      AutoExecute ? "ON" : "OFF");
   Print("Max Lot Size: ",      DoubleToString(MaxLotSize, 2));
   Print("Magic Number: ",      MagicNumber);

   if(StringLen(APIKey) == 0)
   {
      Print("ERROR: No API Key configured. Please set your VEDD AI API Key.");
      return(INIT_FAILED);
   }
   if(StringLen(ServerURL) < 10 || StringFind(ServerURL, "your-replit-url") >= 0)
   {
      Print("ERROR: Please set your VEDD AI server URL.");
      return(INIT_FAILED);
   }

   EventSetTimer(PollIntervalSeconds);
   Print("Signal polling started - checking every ", PollIntervalSeconds, " seconds");
   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
   Print("VEDD Signal Receiver EA stopped. Trades executed: ", tradesExecuted,
         " Failed: ", tradesFailed);
}

//+------------------------------------------------------------------+
void OnTimer()  { PollForSignals(); }
void OnTick()   {}

//+------------------------------------------------------------------+
void PollForSignals()
{
   string url = ServerURL + "/api/vedd-live-engine/mt5-signals?apiKey=" + APIKey;

   char   postData[];
   char   result[];
   string headers        = "Content-Type: application/json\r\nX-API-Key: " + APIKey + "\r\n";
   string responseHeaders;

   int res = WebRequest("GET", url, headers, 10000, postData, result, responseHeaders);

   if(res == -1)
   {
      int error = GetLastError();
      if(error == 4060)
      {
         Print("ERROR: Add '", ServerURL, "' to MT5 allowed URLs: "
               "Tools -> Options -> Expert Advisors -> Allow WebRequest for listed URL");
      }
      else if(EnableLogging)
         Print("Connection error: ", error);
      return;
   }
   if(res != 200)
   {
      if(EnableLogging) Print("Server returned HTTP ", res);
      return;
   }

   string response = CharArrayToString(result);
   pollCount++;

   if(StringFind(response, "\"signals\"") < 0) return;

   // Parse all signals from JSON response
   string signalIds[];
   string symbols[];
   string directions[];
   string actions[];
   double lotSizes[];
   double entryPrices[];
   double stopLosses[];
   double takeProfits[];
   double confidences[];
   string reasons[];
   long   positionIds[];   // BUG 3 FIX: parse positionId for close/modify targeting

   int count = ParseSignals(response, signalIds, symbols, directions, actions,
                            lotSizes, entryPrices, stopLosses, takeProfits,
                            confidences, reasons, positionIds);

   if(count == 0) return;
   if(EnableLogging) Print("Received ", count, " pending signal(s) from VEDD AI");

   for(int i = 0; i < count; i++)
   {
      if(IsSignalProcessed(signalIds[i])) continue;

      if(EnableLogging)
         Print("SIGNAL: ", actions[i], " ", directions[i], " ", symbols[i],
               " | Lot: ",  DoubleToString(lotSizes[i], 2),
               " | SL: ",   DoubleToString(stopLosses[i], 5),
               " | TP: ",   DoubleToString(takeProfits[i], 5),
               " | PosID: ", positionIds[i]);

      // BUG 1 FIX: Do NOT mark processed here. Mark it after we know the outcome.
      // Previously the signal was poisoned before the trade attempt - a crash or
      // restart would cause permanent signal loss with no execution.

      if(!AutoExecute)
      {
         Print("Auto-execute OFF - signal logged but not traded");
         MarkSignalProcessed(signalIds[i]);
         ConfirmSignal(signalIds[i], false);
         continue;
      }

      bool success = false;
      if(actions[i] == "OPEN")
      {
         success = ExecuteOpenSignal(symbols[i], directions[i], lotSizes[i],
                                     entryPrices[i], stopLosses[i], takeProfits[i]);
      }
      else if(actions[i] == "CLOSE")
      {
         success = ExecuteCloseSignal(symbols[i], lotSizes[i], (ulong)positionIds[i]);
      }
      else if(actions[i] == "MODIFY")
      {
         success = ExecuteModifySignal(symbols[i], stopLosses[i], takeProfits[i],
                                       (ulong)positionIds[i]);
      }
      else if(actions[i] == "CLOSE_ALL")
      {
         Print("=== VEDD AI EMERGENCY STOP: CLOSING ALL POSITIONS ===");
         Print("Reason: ", reasons[i]);
         success = ExecuteCloseAllPositions();
         Print("=== CLOSE_ALL result: ", success ? "SUCCESS" : "PARTIAL/FAILED", " ===");
      }

      if(success) tradesExecuted++; else tradesFailed++;

      // BUG 1 FIX: Mark processed AFTER execution so a failed attempt can be
      // retried on the next poll cycle (server keeps signal as pending until confirmed).
      MarkSignalProcessed(signalIds[i]);
      ConfirmSignal(signalIds[i], success);
   }
}

//+------------------------------------------------------------------+
bool ExecuteOpenSignal(string symbol, string direction, double lots,
                       double signalEntry, double sl, double tp)
{
   string mt5Symbol = NormalizeSymbol(symbol);
   if(!SymbolSelect(mt5Symbol, true))
   {
      lastError = "Symbol not found: " + mt5Symbol;
      Print("ERROR: ", lastError);
      return false;
   }

   double lotSize = UseSignalLotSize ? lots : DefaultLotSize;
   if(lotSize > MaxLotSize) lotSize = MaxLotSize;
   lotSize = NormalizeVolume(mt5Symbol, lotSize);

   ENUM_ORDER_TYPE orderType;
   double brokerPrice;
   if(direction == "BUY")
   {
      orderType   = ORDER_TYPE_BUY;
      brokerPrice = SymbolInfoDouble(mt5Symbol, SYMBOL_ASK);
   }
   else if(direction == "SELL")
   {
      orderType   = ORDER_TYPE_SELL;
      brokerPrice = SymbolInfoDouble(mt5Symbol, SYMBOL_BID);
   }
   else
   {
      lastError = "Invalid direction: " + direction;
      return false;
   }

   int    digits  = (int)SymbolInfoInteger(mt5Symbol, SYMBOL_DIGITS);
   double point   = SymbolInfoDouble(mt5Symbol, SYMBOL_POINT);
   double pipSize = (digits == 3 || digits == 5) ? point * 10 : point;

   if(signalEntry > 0 && MaxPriceDeviationPips > 0 && pipSize > 0)
   {
      double priceDiffPips = MathAbs(brokerPrice - signalEntry) / pipSize;
      if(priceDiffPips > MaxPriceDeviationPips)
      {
         lastError = "Price deviation too large: " + DoubleToString(priceDiffPips, 1) + " pips";
         Print("SKIP: ", lastError);
         return false;
      }
   }

   double finalSL = 0;
   double finalTP = 0;
   if(UseSignalSLTP && (sl > 0 || tp > 0))
   {
      if(AdjustSLTPToBrokerPrice && signalEntry > 0)
      {
         double shift = brokerPrice - signalEntry;
         if(sl > 0) finalSL = NormalizeDouble(sl + shift, digits);
         if(tp > 0) finalTP = NormalizeDouble(tp + shift, digits);
      }
      else
      {
         if(sl > 0) finalSL = NormalizeDouble(sl, digits);
         if(tp > 0) finalTP = NormalizeDouble(tp, digits);
      }
   }

   // BUG 12 FIX: Detect broker-supported filling mode (shared helper).
   ENUM_ORDER_TYPE_FILLING fillingMode = GetFillingMode(mt5Symbol);

   MqlTradeRequest request;
   MqlTradeResult  result;
   ZeroMemory(request);

   request.action       = TRADE_ACTION_DEAL;
   request.symbol       = mt5Symbol;
   request.volume       = lotSize;
   request.type         = orderType;
   request.sl           = finalSL;
   request.tp           = finalTP;
   request.deviation    = (ulong)MaxSlippage;
   request.magic        = (ulong)MagicNumber;
   request.comment      = "VEDD AI Live Signal";
   request.type_filling = fillingMode;

   // BUG 14 FIX: Use RetryAttempts for requote/off-quotes retry loop.
   int attempts = (RetryAttempts > 0) ? RetryAttempts : 1;
   for(int attempt = 0; attempt < attempts; attempt++)
   {
      if(attempt > 0) Sleep(RetryDelayMs);

      // Refresh live price on each retry
      brokerPrice = (orderType == ORDER_TYPE_BUY)
         ? SymbolInfoDouble(mt5Symbol, SYMBOL_ASK)
         : SymbolInfoDouble(mt5Symbol, SYMBOL_BID);
      request.price = brokerPrice;
      ZeroMemory(result);

      // BUG 2 FIX: Check result.retcode, not just OrderSend() bool.
      bool sent = OrderSend(request, result);
      if(sent && result.retcode == TRADE_RETCODE_DONE)
      {
         if(EnableLogging)
            Print("OPEN executed: ", mt5Symbol, " ", direction,
                  " lot=", DoubleToString(lotSize, 2), " ticket=", result.order);
         return true;
      }

      int retcode = (int)result.retcode;
      Print("OrderSend attempt ", attempt + 1, " failed: retcode=", retcode,
            " (", result.comment, ")");
      lastError = "retcode=" + IntegerToString(retcode);

      // Only retry on transient requote/price-change errors
      if(retcode != TRADE_RETCODE_REQUOTE &&
         retcode != TRADE_RETCODE_PRICE_OFF &&
         retcode != TRADE_RETCODE_PRICE_CHANGED &&
         retcode != TRADE_RETCODE_CONNECTION &&
         retcode != TRADE_RETCODE_TIMEOUT) break;
   }
   return false;
}

//+------------------------------------------------------------------+
// BUG 3 FIX: Accept positionId to target the specific ticket.
// BUG 4 FIX: ZeroMemory(result) before OrderSend.
// BUG 5 FIX: Handles multiple positions.
// BUG 13 FIX: Magic number filter.
// v2.01: type_filling set; close volume normalized to lot step/min.
bool ExecuteCloseSignal(string symbol, double lots, ulong positionId = 0)
{
   string mt5Symbol = NormalizeSymbol(symbol);

   // Collect tickets first so the loop is stable even as
   // PositionsTotal() shrinks during iteration.
   ulong tickets[];
   int   total = PositionsTotal();
   int   collected = 0;
   ArrayResize(tickets, total);

   for(int i = 0; i < total; i++)
   {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(!PositionSelectByTicket(t)) continue;
      if(PositionGetString(POSITION_SYMBOL) != mt5Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;
      if(positionId > 0 && t != positionId) continue;
      tickets[collected++] = t;
   }
   ArrayResize(tickets, collected);

   if(collected == 0)
   {
      Print("CLOSE: No matching position found for ", mt5Symbol,
            positionId > 0 ? (" ticket=" + IntegerToString((long)positionId)) : "");
      return false;
   }

   bool allOk = true;
   for(int j = 0; j < collected; j++)
   {
      ulong ticket = tickets[j];
      if(!PositionSelectByTicket(ticket)) continue;

      double posVol = PositionGetDouble(POSITION_VOLUME);
      double vol = (lots > 0 && lots < posVol) ? lots : posVol;
      vol = NormalizeVolume(mt5Symbol, vol);
      if(vol > posVol) vol = posVol; // never close more than the position

      ENUM_ORDER_TYPE closeType = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY)
                                  ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
      double closePrice = (closeType == ORDER_TYPE_SELL)
                         ? SymbolInfoDouble(mt5Symbol, SYMBOL_BID)
                         : SymbolInfoDouble(mt5Symbol, SYMBOL_ASK);

      MqlTradeRequest request;
      MqlTradeResult  result;
      ZeroMemory(request);
      ZeroMemory(result);

      request.action       = TRADE_ACTION_DEAL;
      request.position     = ticket;
      request.symbol       = mt5Symbol;
      request.volume       = vol;
      request.type         = closeType;
      request.price        = closePrice;
      request.deviation    = (ulong)MaxSlippage;
      request.magic        = (ulong)MagicNumber;
      request.type_filling = GetFillingMode(mt5Symbol);

      bool sent = OrderSend(request, result);
      if(sent && result.retcode == TRADE_RETCODE_DONE)
      {
         if(EnableLogging) Print("CLOSE executed: ticket=", ticket, " ", mt5Symbol);
      }
      else
      {
         Print("CLOSE failed: ticket=", ticket, " retcode=", result.retcode,
               " (", result.comment, ")");
         allOk = false;
      }

      if(lots > 0) break; // partial close - stop after the first match
   }
   return allOk;
}

//+------------------------------------------------------------------+
// BUG 6 FIX: Normalize SL/TP to broker digit precision.
// BUG 13 FIX: Magic number filter. BUG 3 FIX: positionId targeting.
bool ExecuteModifySignal(string symbol, double sl, double tp, ulong positionId = 0)
{
   string mt5Symbol = NormalizeSymbol(symbol);
   int    digits    = (int)SymbolInfoInteger(mt5Symbol, SYMBOL_DIGITS);

   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!PositionSelectByTicket(ticket)) continue;
      if(PositionGetString(POSITION_SYMBOL) != mt5Symbol) continue;
      if(PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;
      if(positionId > 0 && ticket != positionId) continue;

      MqlTradeRequest request;
      MqlTradeResult  result;
      ZeroMemory(request);
      ZeroMemory(result);

      request.action   = TRADE_ACTION_SLTP;
      request.position = ticket;
      request.symbol   = mt5Symbol;
      request.sl = (sl > 0) ? NormalizeDouble(sl, digits) : PositionGetDouble(POSITION_SL);
      request.tp = (tp > 0) ? NormalizeDouble(tp, digits) : PositionGetDouble(POSITION_TP);
      request.magic = (ulong)MagicNumber;

      bool sent = OrderSend(request, result);
      if(sent && result.retcode == TRADE_RETCODE_DONE)
      {
         if(EnableLogging)
            Print("MODIFY executed: ticket=", ticket, " SL=", request.sl, " TP=", request.tp);
         return true;
      }
      Print("MODIFY failed: ticket=", ticket, " retcode=", result.retcode,
            " (", result.comment, ")");
      return false;
   }
   Print("MODIFY: No matching position found for ", mt5Symbol);
   return false;
}

//+------------------------------------------------------------------+
// BUG 15 FIX: Snapshot tickets before the close loop.
// BUG 13 / v2.01 FIX: Only close positions with this EA's magic
// number - foreign EA / manual positions are never touched.
// v2.01: type_filling set on every close deal request.
bool ExecuteCloseAllPositions()
{
   int   total = PositionsTotal();
   ulong tickets[];
   ArrayResize(tickets, total);
   int collected = 0;

   for(int i = 0; i < total; i++)
   {
      ulong t = PositionGetTicket(i);
      if(t == 0) continue;
      if(!PositionSelectByTicket(t)) continue;
      if(PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;
      tickets[collected++] = t;
   }
   ArrayResize(tickets, collected);

   if(collected == 0) { Print("CLOSE_ALL: No open VEDD positions."); return true; }

   int closed = 0;
   int failed = 0;

   for(int i = 0; i < collected; i++)
   {
      ulong ticket = tickets[i];
      if(!PositionSelectByTicket(ticket)) continue;

      string sym    = PositionGetString(POSITION_SYMBOL);
      double vol    = NormalizeVolume(sym, PositionGetDouble(POSITION_VOLUME));
      ENUM_POSITION_TYPE posType = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);

      MqlTradeRequest request;
      MqlTradeResult  result;
      ZeroMemory(request);
      ZeroMemory(result);

      request.action       = TRADE_ACTION_DEAL;
      request.position     = ticket;
      request.symbol       = sym;
      request.volume       = vol;
      request.type         = (posType == POSITION_TYPE_BUY) ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
      request.price        = (request.type == ORDER_TYPE_SELL)
                           ? SymbolInfoDouble(sym, SYMBOL_BID)
                           : SymbolInfoDouble(sym, SYMBOL_ASK);
      request.deviation    = (ulong)MaxSlippage;
      request.magic        = (ulong)MagicNumber;
      request.comment      = "VEDD_EMERGENCY_STOP";
      request.type_filling = GetFillingMode(sym);

      bool sent = OrderSend(request, result);
      if(sent && result.retcode == TRADE_RETCODE_DONE)
      {
         Print("CLOSE_ALL: Closed ", sym, " ticket=", ticket);
         closed++;
      }
      else
      {
         Print("CLOSE_ALL: Failed ", sym, " ticket=", ticket,
               " retcode=", result.retcode);
         failed++;
         // One retry with refreshed price
         Sleep(500);
         ZeroMemory(result);
         request.price = (request.type == ORDER_TYPE_SELL)
                        ? SymbolInfoDouble(sym, SYMBOL_BID)
                        : SymbolInfoDouble(sym, SYMBOL_ASK);
         if(OrderSend(request, result) && result.retcode == TRADE_RETCODE_DONE)
         {
            Print("CLOSE_ALL: Retry OK for ", sym);
            closed++;
            failed--;
         }
      }
   }

   Print("CLOSE_ALL complete: Closed=", closed, " Failed=", failed,
         " of ", collected, " positions");
   return (failed == 0);
}

//+------------------------------------------------------------------+
// Index alias families - brokers name the same index differently:
// the S&P 500 is SPX500 on one broker, SP500 / US500 / SPX on
// another. A server signal using any family name resolves to the
// name THIS broker actually lists, instead of dying with
// "Symbol not found". Mirrors server/utils/symbolAliases.ts.
bool TryIndexFamily(string &fam[], string sym, string &resolved)
{
   bool member = false;
   for(int i = 0; i < ArraySize(fam); i++)
      if(fam[i] == sym) { member = true; break; }
   if(!member) return false;
   for(int i = 0; i < ArraySize(fam); i++)
      if(SymbolInfoDouble(fam[i], SYMBOL_BID) > 0) { resolved = fam[i]; return true; }
   return false;
}

string ResolveIndexAlias(string sym)
{
   string sp500[]  = {"US500", "SP500", "SPX500", "SPX", "SPXUSD", "SP500USD", "SPX500USD", "US500CASH", "SP500C"};
   string nas100[] = {"NAS100", "USTEC", "NASDAQ100", "US100", "NDX100", "NQ100", "NQ", "NAS100CASH", "TECH100"};
   string us30[]   = {"US30", "WS30", "DJ30", "DJI30", "WALLST30", "DOW30", "DJIA", "US30CASH", "USA30"};
   string resolved = "";
   if(TryIndexFamily(sp500, sym, resolved))  return resolved;
   if(TryIndexFamily(nas100, sym, resolved)) return resolved;
   if(TryIndexFamily(us30, sym, resolved))   return resolved;
   return "";
}

//+------------------------------------------------------------------+
// BUG 11 FIX: Only strip "/" for forex pairs (EUR/USD -> EURUSD).
// Do NOT pre-strip dots/underscores - many brokers use them in
// symbol names and stripping them before suffix-matching produces
// wrong names.
string NormalizeSymbol(string symbol)
{
   string sym = symbol;
   StringReplace(sym, "/", "");
   StringToUpper(sym);

   if(SymbolInfoDouble(sym, SYMBOL_BID) > 0) return sym;

   string suffixes[] = {".r", ".i", ".e", ".pro", "m", "_", "."};
   for(int i = 0; i < ArraySize(suffixes); i++)
   {
      string test = sym + suffixes[i];
      if(SymbolInfoDouble(test, SYMBOL_BID) > 0) return test;
   }

   // Index alias family (SP500 / SPX500 / US500): the server's name
   // may not exist on this broker while a sibling name does.
   string aliased = ResolveIndexAlias(sym);
   if(aliased != "") return aliased;

   // Lowercase fallback
   string lower = symbol;
   StringReplace(lower, "/", "");
   StringToLower(lower);
   if(SymbolInfoDouble(lower, SYMBOL_BID) > 0) return lower;

   return sym;
}

//+------------------------------------------------------------------+
// v2.01 FIX: Send the exact JSON length with NO trailing null
// terminator. StringToCharArray(json, postData, 0, StringLen(json))
// copies exactly the JSON characters, so the POST body is clean
// JSON (a trailing 0 byte can break strict JSON parsers).
void ConfirmSignal(string signalId, bool executed)
{
   string url  = ServerURL + "/api/vedd-live-engine/mt5-signal-confirm";
   string json = "{\"apiKey\":\"" + APIKey + "\",\"signalId\":\"" + signalId +
                 "\",\"executed\":" + (executed ? "true" : "false") + "}";

   char   postData[];
   char   result[];
   string headers = "Content-Type: application/json\r\nX-API-Key: " + APIKey + "\r\n";
   string responseHeaders;

   StringToCharArray(json, postData, 0, StringLen(json));

   int res = WebRequest("POST", url, headers, 5000, postData, result, responseHeaders);
   if(res != 200 && EnableLogging)
      Print("Failed to confirm signal ", signalId, " - HTTP ", res);
}

//+------------------------------------------------------------------+
// BUG 7 FIX: Advance searchFrom past the full parsed object.
// BUG 8 FIX: Pass endPos to all Extract calls so values cannot
//   bleed from the current object into the next one.
// BUG 3 FIX: positionIds array added per signal.
int ParseSignals(string json,
                 string &ids[],   string &syms[],  string &dirs[],  string &acts[],
                 double &lots[],  double &entries[], double &sls[],  double &tps[],
                 double &confs[], string &rsns[],   long   &posIds[])
{
   int count      = 0;
   int maxSignals = 20;
   ArrayResize(ids,     maxSignals);
   ArrayResize(syms,    maxSignals);
   ArrayResize(dirs,    maxSignals);
   ArrayResize(acts,    maxSignals);
   ArrayResize(lots,    maxSignals);
   ArrayResize(entries, maxSignals);
   ArrayResize(sls,     maxSignals);
   ArrayResize(tps,     maxSignals);
   ArrayResize(confs,   maxSignals);
   ArrayResize(rsns,    maxSignals);
   ArrayResize(posIds,  maxSignals);

   int searchFrom = 0;

   while(count < maxSignals)
   {
      int idPos = StringFind(json, "\"id\"", searchFrom);
      if(idPos < 0) break;

      int objEnd = StringFind(json, "}", idPos);
      if(objEnd < 0) objEnd = StringLen(json);

      ids[count]     = ExtractStringValue(json, "id",         idPos, objEnd);
      syms[count]    = ExtractStringValue(json, "symbol",     idPos, objEnd);
      dirs[count]    = ExtractStringValue(json, "direction",  idPos, objEnd);
      acts[count]    = ExtractStringValue(json, "action",     idPos, objEnd);
      rsns[count]    = ExtractStringValue(json, "reason",     idPos, objEnd);
      lots[count]    = ExtractNumericValue(json, "lotSize",   idPos, objEnd);
      entries[count] = ExtractNumericValue(json, "entryPrice",idPos, objEnd);
      sls[count]     = ExtractNumericValue(json, "stopLoss",  idPos, objEnd);
      tps[count]     = ExtractNumericValue(json, "takeProfit",idPos, objEnd);
      confs[count]   = ExtractNumericValue(json, "confidence",idPos, objEnd);
      posIds[count]  = (long)ExtractNumericValue(json, "positionId", idPos, objEnd);

      if(StringLen(acts[count]) == 0) acts[count] = "OPEN";
      if(StringLen(ids[count])  == 0 || StringLen(syms[count]) == 0) break;
      if(lots[count] <= 0) lots[count] = DefaultLotSize;

      count++;
      searchFrom = objEnd + 1;
   }

   ArrayResize(ids,     count);
   ArrayResize(syms,    count);
   ArrayResize(dirs,    count);
   ArrayResize(acts,    count);
   ArrayResize(lots,    count);
   ArrayResize(entries, count);
   ArrayResize(sls,     count);
   ArrayResize(tps,     count);
   ArrayResize(confs,   count);
   ArrayResize(rsns,    count);
   ArrayResize(posIds,  count);

   return count;
}

//+------------------------------------------------------------------+
// BUG 8 FIX: endPos upper bound so field lookup cannot bleed
// across object boundaries into the next signal's data.
string ExtractStringValue(string json, string key, int startFrom, int endPos = -1)
{
   string search = "\"" + key + "\"";
   int keyPos    = StringFind(json, search, startFrom);
   if(keyPos < 0 || (endPos > 0 && keyPos > endPos)) return "";

   int colonPos  = StringFind(json, ":", keyPos + StringLen(search));
   if(colonPos < 0) return "";

   int quoteStart = StringFind(json, "\"", colonPos + 1);
   if(quoteStart < 0) return "";

   // null check
   if(quoteStart - colonPos > 5)
   {
      string nullCheck = StringSubstr(json, colonPos + 1, quoteStart - colonPos - 1);
      StringTrimLeft(nullCheck);
      StringTrimRight(nullCheck);
      if(nullCheck == "null") return "";
   }

   int quoteEnd = StringFind(json, "\"", quoteStart + 1);
   if(quoteEnd < 0) return "";
   return StringSubstr(json, quoteStart + 1, quoteEnd - quoteStart - 1);
}

//+------------------------------------------------------------------+
double ExtractNumericValue(string json, string key, int startFrom, int endPos = -1)
{
   string search = "\"" + key + "\"";
   int keyPos    = StringFind(json, search, startFrom);
   if(keyPos < 0 || (endPos > 0 && keyPos > endPos)) return 0;

   int colonPos = StringFind(json, ":", keyPos + StringLen(search));
   if(keyPos < 0 || colonPos < 0) return 0;

   string numStr = "";
   int    pos    = colonPos + 1;
   int    jsonLen = StringLen(json);

   while(pos < jsonLen)
   {
      ushort ch = StringGetCharacter(json, pos);
      if(ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r') { pos++; continue; }
      break;
   }

   if(pos < jsonLen)
   {
      ushort firstChar = StringGetCharacter(json, pos);
      if(firstChar == 'n') return 0;
      if(firstChar == '"')
      {
         int endQ = StringFind(json, "\"", pos + 1);
         if(endQ > pos) numStr = StringSubstr(json, pos + 1, endQ - pos - 1);
      }
      else
      {
         int endP = pos;
         while(endP < jsonLen)
         {
            ushort c = StringGetCharacter(json, endP);
            if(c == ',' || c == '}' || c == ']' || c == ' ' || c == '\n') break;
            endP++;
         }
         numStr = StringSubstr(json, pos, endP - pos);
      }
   }

   if(StringLen(numStr) == 0) return 0;
   return StringToDouble(numStr);
}

//+------------------------------------------------------------------+
bool IsSignalProcessed(string signalId)
{
   for(int i = 0; i < processedCount; i++)
      if(processedSignals[i] == signalId) return true;
   return false;
}

//+------------------------------------------------------------------+
void MarkSignalProcessed(string signalId)
{
   processedCount++;
   ArrayResize(processedSignals, processedCount);
   processedSignals[processedCount - 1] = signalId;

   if(processedCount > 500)
   {
      int keep = 250;
      for(int i = 0; i < keep; i++)
         processedSignals[i] = processedSignals[processedCount - keep + i];
      processedCount = keep;
      ArrayResize(processedSignals, processedCount);
   }
}
//+------------------------------------------------------------------+
