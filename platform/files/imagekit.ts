import "server-only";
import ImageKit from "imagekit";
import { serverEnv } from "@/platform/config/server-env";

let client: ImageKit | undefined;

export function getImageKit(): ImageKit {
  if (!client) {
    const env = serverEnv();
    client = new ImageKit({
      publicKey: env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY,
      privateKey: env.IMAGEKIT_PRIVATE_KEY,
      urlEndpoint: env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT,
    });
  }
  return client;
}

/**
 * Short-lived URL for a PRIVATE file (member ID documents). Generated on the
 * server for staff only; never stored, so a leaked link stops working.
 */
export function signedFileUrl(path: string, expireSeconds = 300): string {
  return getImageKit().url({ path, signed: true, expireSeconds });
}
