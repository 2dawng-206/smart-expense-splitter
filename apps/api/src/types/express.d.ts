declare global {
  namespace Express {
    interface Request {
      /** Được gắn bởi middleware requireAuth */
      auth?: { userId: string };
    }
  }
}

export {};
