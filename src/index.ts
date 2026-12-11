import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_shortener_secret';

app.use(cors());
app.use(express.json());

interface AuthRequest extends Request {
  userId?: number;
}

const authenticate = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token mancante o formato non valido' });
    return;
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: number };
    req.userId = decoded.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Token non valido o scaduto' });
  }
};

const isValidHttpUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const generateShortCode = (): string => {
  return crypto.randomBytes(4).toString('base64url').slice(0, 6);
};

// --- AUTH ROUTES ---

app.post('/auth/register', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;
  if (!email || !password || password.length < 6) {
    res.status(400).json({ error: 'Email valida e password di almeno 6 caratteri richieste' });
    return;
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: 'Email già registrata' });
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email, password: hashedPassword },
      select: { id: true, email: true, createdAt: true },
    });

    res.status(201).json({ message: 'Utente registrato', user });
  } catch {
    res.status(500).json({ error: 'Errore interno durante la registrazione' });
  }
});

app.post('/auth/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;
  if (!email || !password) {
    res.status(400).json({ error: 'Email e password obbligatorie' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      res.status(401).json({ error: 'Credenziali non valide' });
      return;
    }

    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token });
  } catch {
    res.status(500).json({ error: 'Errore interno durante il login' });
  }
});

// --- URL MANAGEMENT ROUTES (Protette) ---

app.post('/urls', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const { originalUrl, customAlias, title } = req.body;

  if (!originalUrl || !isValidHttpUrl(originalUrl)) {
    res.status(400).json({ error: 'Inserisci un URL valido con http:// o https://' });
    return;
  }

  const shortCode = customAlias ? String(customAlias).trim() : generateShortCode();

  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(shortCode)) {
    res.status(400).json({ error: 'L\'alias deve contenere tra 3 e 20 caratteri alfanumerici' });
    return;
  }

  try {
    const existingCode = await prisma.shortUrl.findUnique({ where: { shortCode } });
    if (existingCode) {
      res.status(409).json({ error: 'Questo short code o alias è già in uso' });
      return;
    }

    const created = await prisma.shortUrl.create({
      data: {
        originalUrl,
        shortCode,
        title: title || null,
        userId: req.userId!,
      },
    });

    res.status(201).json({
      ...created,
      shortUrl: `http://localhost:${PORT}/${created.shortCode}`,
    });
  } catch {
    res.status(500).json({ error: 'Errore nella creazione dello short link' });
  }
});

app.get('/urls', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const urls = await prisma.shortUrl.findMany({
      where: { userId: req.userId },
      include: {
        _count: { select: { clicks: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formatted = urls.map((u) => ({
      ...u,
      shortUrl: `http://localhost:${PORT}/${u.shortCode}`,
    }));

    res.json(formatted);
  } catch {
    res.status(500).json({ error: 'Errore nel recupero degli URL' });
  }
});

app.get('/urls/:code/stats', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const shortCode = String(req.params.code);

  try {
    const urlRecord = await prisma.shortUrl.findFirst({
      where: { shortCode, userId: req.userId },
      include: {
        clicks: {
          orderBy: { clickedAt: 'desc' },
          take: 20,
        },
        _count: { select: { clicks: true } },
      },
    });

    if (!urlRecord) {
      res.status(404).json({ error: 'Link non trovato o accesso negato' });
      return;
    }

    res.json({
      shortCode: urlRecord.shortCode,
      originalUrl: urlRecord.originalUrl,
      title: urlRecord.title,
      totalClicks: urlRecord._count.clicks,
      recentClicks: urlRecord.clicks,
    });
  } catch {
    res.status(500).json({ error: 'Errore nel recupero delle statistiche' });
  }
});

app.delete('/urls/:code', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const shortCode = String(req.params.code);

  try {
    const urlRecord = await prisma.shortUrl.findFirst({
      where: { shortCode, userId: req.userId },
    });

    if (!urlRecord) {
      res.status(404).json({ error: 'Link non trovato o accesso negato' });
      return;
    }

    await prisma.shortUrl.delete({ where: { id: urlRecord.id } });
    res.status(204).send();
  } catch {
    res.status(500).json({ error: 'Errore nell\'eliminazione del link' });
  }
});

// --- PUBLIC REDIRECT ROUTE (Deve stare in fondo) ---

app.get('/:code', async (req: Request, res: Response): Promise<void> => {
  const shortCode = String(req.params.code);

  try {
    const urlRecord = await prisma.shortUrl.findUnique({
      where: { shortCode },
    });

    if (!urlRecord) {
      res.status(404).json({ error: 'Short link inesistente' });
      return;
    }

    await prisma.clickEvent.create({
      data: {
        shortUrlId: urlRecord.id,
        userAgent: req.headers['user-agent'] || 'Unknown',
        referer: req.headers.referer || 'Direct',
      },
    });

    res.redirect(302, urlRecord.originalUrl);
  } catch {
    res.status(500).json({ error: 'Errore durante il redirect' });
  }
});

app.listen(PORT, () => {
  console.log(`URL Shortener API in ascolto su http://localhost:${PORT}`);
});