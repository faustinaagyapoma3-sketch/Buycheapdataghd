# Buycheapdata Moolre deployment

This package contains the storefront and Node/Express server for Moolre hosted checkout. Your existing `mtn_logo.jpg` is not included; copy it into this folder before deployment.

## Deploy

1. Copy your `mtn_logo.jpg` into this folder.
2. Run `npm install` and start with `npm start`. The service listens on `PORT`.
3. Add the variables in `.env.example` as private environment variables on your host. Do not commit `.env`.
4. In Moolre, use: `https://YOUR-DOMAIN/api/moolre/callback`
5. Set `PUBLIC_BASE_URL` to the same HTTPS origin, without a trailing slash.

The frontend calls `/api/moolre/create-payment` and `/api/moolre/status`, so the frontend and server should use the same domain.
