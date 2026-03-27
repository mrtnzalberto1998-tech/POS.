import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import https from "https";
import axios from "axios";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedRate: { rate: number; source: string; timestamp: number } | null = null;

function isCacheStale(): boolean {
  if (!cachedRate) return true;
  
  const now = new Date();
  // Venezuela is UTC-4. We use UTC methods on a shifted date to simulate VET.
  const vetNow = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const vetLast = new Date(cachedRate.timestamp - 4 * 60 * 60 * 1000);

  // Find the most recent scheduled update point (9 AM or 5 PM on business days)
  const getLatestUpdatePoint = (date: Date) => {
    let p = new Date(date);
    p.setUTCHours(17, 0, 0, 0);
    if (p > date) p.setUTCHours(9, 0, 0, 0);
    if (p > date) {
      p.setUTCDate(p.getUTCDate() - 1);
      p.setUTCHours(17, 0, 0, 0);
    }
    // Adjust for weekends (if update point falls on Sat/Sun, it means the last real update was Friday 5 PM)
    while (p.getUTCDay() === 0 || p.getUTCDay() === 6) {
      p.setUTCDate(p.getUTCDate() - 1);
      p.setUTCHours(17, 0, 0, 0);
    }
    return p;
  };

  const latestUpdate = getLatestUpdatePoint(vetNow);
  
  // Also enforce a minimum cache time of 10 minutes to prevent rapid hits regardless of schedule
  const minCacheTime = 10 * 60 * 1000;
  if (now.getTime() - cachedRate.timestamp < minCacheTime) return false;

  return vetLast < latestUpdate;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // API Route for BCV Rate
  app.get("/api/bcv-rate", async (req, res) => {
    const force = req.query.force === 'true';

    // Check cache first (unless forced)
    if (!force && !isCacheStale() && cachedRate) {
      console.log(`Serving cached rate: ${cachedRate.rate} (Source: ${cachedRate.source})`);
      return res.json({ rate: cachedRate.rate, source: cachedRate.source, cached: true });
    }

    const bcvUrl = "https://www.bcv.org.ve/";
    const fallbackUrl = "https://ve.dolarapi.com/v1/dolares/oficial";
    const fallbackUrl2 = "https://pydolarve.org/api/v1/dollar?page=bcv";
    
    try {
      let rate = 0;
      let source = '';

      // Try official BCV first
      try {
        const response = await axios.get(bcvUrl, {
          httpsAgent: new https.Agent({
            rejectUnauthorized: false,
          }),
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'es-ES,es;q=0.9',
          },
          timeout: 15000,
        });

        const htmlContent = response.data;
        // Refined patterns to specifically target the USD rate container
        const patterns = [
          /id="dolar"[\s\S]*?<strong>\s*(\d{1,3},\d{2,10})\s*<\/strong>/,
          /id="dolar"[\s\S]*?(\d{1,3},\d{2,10})/,
          /USD[\s\S]*?(\d{1,3},\d{2,10})/,
          /<strong>\s*(\d{1,3},\d{2,10})\s*<\/strong>/, // Fallback to any strong tag if specific ones fail
          /(\d{1,3},\d{4,10})\s*Bs/
        ];

        for (let i = 0; i < patterns.length; i++) {
          const match = htmlContent.match(patterns[i]);
          if (match && match[1]) {
            let rateString = match[1].replace(',', '.').trim();
            const parsedRate = parseFloat(rateString);
            if (parsedRate > 10 && parsedRate < 2000) {
              rate = parsedRate;
              source = 'BCV';
              break;
            }
          }
        }
      } catch (bcvError) {
        console.log("BCV Official site slow or unreachable, trying fallbacks...");
      }

      if (rate === 0) {
        // Fallback 1: DolarAPI
        try {
          const fallbackResponse = await axios.get(fallbackUrl, { timeout: 8000 });
          const data = fallbackResponse.data;
          rate = data.price || data.promedio;
          source = 'DolarAPI';
        } catch (f1Error) {
          console.warn("Fallback 1 (DolarAPI) failed, trying Fallback 2...");
        }
      }

      if (rate === 0) {
        // Fallback 2: PyDolarVE
        try {
          const fallbackResponse2 = await axios.get(fallbackUrl2, { timeout: 8000 });
          const data = fallbackResponse2.data;
          rate = data?.monitors?.bcv?.price || data?.price;
          source = 'PyDolarVE';
        } catch (f2Error) {
          console.warn("Fallback 2 (PyDolarVE) failed.");
        }
      }

      if (rate > 10) {
        cachedRate = { rate, source, timestamp: Date.now() };
        return res.json({ rate, source });
      }

      res.status(404).json({ error: "Could not find rate in any source" });
    } catch (e) {
      console.error("Error fetching BCV rate from all sources:", e);
      res.status(500).json({ 
        error: "Failed to fetch BCV rate", 
        details: axios.isAxiosError(e) ? `Timeout/Network Error: ${e.message}` : String(e) 
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
