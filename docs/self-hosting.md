# Self-hosting Boxjelly

Boxjelly runs as one Cloudflare Worker on the free tier. R2 requires a payment method on file, but the 5 GB storage ceiling keeps usage well under the free 10 GB-month allowance.

## Deploy from your machine

1. Create the database and bucket:

   ```bash
   npx wrangler d1 create box-db
   npx wrangler r2 bucket create box-objects
   ```

2. Replace `database_id` in [`wrangler.jsonc`](../wrangler.jsonc) with the ID the first command printed.
3. On the `box-objects` bucket, add a lifecycle rule that deletes objects after 1 day and aborts incomplete multipart uploads after 1 day. This backs up the hourly cleanup job.
4. Create an R2 API token with **Object Read & Write** access to `box-objects`, then set the Worker secrets. `SERVER_PEPPER` should be 32 random bytes, for example from `openssl rand -base64 32`.

   ```bash
   npx wrangler secret put SERVER_PEPPER
   npx wrangler secret put R2_ACCOUNT_ID
   npx wrangler secret put R2_ACCESS_KEY_ID
   npx wrangler secret put R2_SECRET_ACCESS_KEY
   ```

5. Apply migrations and deploy:

   ```bash
   npm run db:migrate:remote
   npm run deploy
   ```

`wrangler.jsonc` sets `workers_dev` to `false`, so add a [custom domain or route](https://developers.cloudflare.com/workers/configuration/routing/) to reach your Worker, or set it to `true` to use a `workers.dev` URL.

## Deploy from GitHub Actions

The [Build & Deploy](../.github/workflows/deploy.yml) workflow checks every pull request and deploys every push to `main`, applying D1 migrations first, so the API token needs **D1 Edit** as well as Workers permissions.

In a fork, create a `production` environment with a `CLOUDFLARE_API_TOKEN` secret and a `CLOUDFLARE_ACCOUNT_ID` variable, and change the `github.repository` checks on the release and deploy jobs to your repository. The release job opens pull requests, so turn on **Allow GitHub Actions to create and approve pull requests** under Settings → Actions → General.
