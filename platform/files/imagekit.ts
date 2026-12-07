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

/** Best-effort removal of a private file by its path. Returns false (and logs) if it could not be found or deleted. */
export async function deletePrivateFile(path: string): Promise<boolean> {
  try {
    const clean = path.startsWith("/") ? path : `/${path}`;
    const cut = clean.lastIndexOf("/");
    const name = clean.slice(cut + 1).replace(/["\\]/g, "");
    if (!name) return false;
    const found = (await getImageKit().listFiles({ path: clean.slice(0, cut) || "/", searchQuery: `name = "${name}"`, limit: 1 })) as unknown as { type?: string; fileId?: string }[];
    const file = found.find((f) => f.type !== "folder" && f.fileId);
    if (!file?.fileId) return false;
    await getImageKit().deleteFile(file.fileId);
    return true;
  } catch (error) {
    console.error("[imagekit] could not delete a file", error);
    return false;
  }
}
