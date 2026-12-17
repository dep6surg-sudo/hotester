import type { Request, Response } from 'express';
import { appPromise } from '../server.js';

// Vercel routes /api/* requests through this catch-all Serverless Function.
export default async function handler(req: Request, res: Response) {
  const app = await appPromise;
  return app(req, res);
}