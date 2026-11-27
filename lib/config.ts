/**
 * Browser-safe configuration. Only NEXT_PUBLIC_* values belong here.
 * Server secrets are read through platform/config/server-env.ts.
 */
const config = {
  env: {
    imagekit: {
      publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY!,
      urlEndpoint: process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT!,
    },
  },
};

export default config;
