declare global {
  namespace Express {
    interface Request {
      /** Được gắn bởi middleware requireAuth */
      auth?: { userId: string };
      /** Gắn bởi middleware upload sau khi kiểm tra magic bytes (mime là mime PHÁT HIỆN, không phải do client khai) */
      uploadedImage?: { buffer: Buffer; mime: string };
    }
  }
}

export {};
