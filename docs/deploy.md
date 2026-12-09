# Deploy a project site to Cloudflare Pages

Each target repo deploys its site with one short workflow file. That file calls the reusable workflow in this repo. The reusable workflow builds the site and uploads it to Cloudflare Pages.

## What the reusable workflow does

The workflow is `.github/workflows/deploy-site.yml`. It runs these steps:

1. Checks that both secrets are set and that the project name is valid.
2. Checks out the caller repo into `site-repo/`.
3. Checks out this repo (`chirag127/project-pages`) into `project-pages/`.
4. Installs Node.js 24 and runs `npm ci` in `project-pages/`.
5. Builds the site from inside `project-pages/` with `node bin/build-site.ts --repo <workspace>/site-repo --config <workspace>/site-repo/<config> --out <workspace>/site-dist`. The build must run from that folder, because Astro resolves its packages from the current folder.
6. Creates the Cloudflare Pages project if it does not exist yet. The production branch is `main` unless you set another one.
7. Deploys `site-dist/` with `cloudflare/wrangler-action` and `wrangler pages deploy`.
8. Writes the deployment URL to the job summary.

Pushes to the production branch update the live site. Other branches deploy as preview URLs.

## Step 1: Add the two secrets once

The workflow needs two secrets. Add them once per repo, or once for the whole organization.

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | A Cloudflare API token with the permission Account, Cloudflare Pages, Edit. |
| `CLOUDFLARE_ACCOUNT_ID` | The ID of the Cloudflare account that owns the Pages projects. |

### Create the API token

1. Open the Cloudflare dashboard and go to **Manage account**, then **Account API tokens**.
2. Select **Create Token**.
3. Under **Custom token**, select **Get started**.
4. Give the token a name, for example `github-pages-deploy`.
5. Under **Permissions**, choose **Account**, then **Cloudflare Pages**, then **Edit**.
6. Under **Account Resources**, include only your account.
7. Select **Continue to summary**, then **Create Token**.
8. Copy the token. Cloudflare shows it only once.

This one permission is enough. It lets the workflow read, create and deploy Pages projects. It gives no access to DNS, Workers or other products.

### Find the account ID

1. Open the Cloudflare dashboard.
2. Open **Workers & Pages**, or the account home page.
3. Copy the **Account ID** shown in the side panel. You can also copy it from the dashboard URL: it is the long hex string after `dash.cloudflare.com/`.

The account ID is not secret, but storing it as a secret keeps all deploy settings in one place.

### Option A: repo secrets

Do this in every repo that deploys a site.

1. Open the repo on GitHub.
2. Go to **Settings**, then **Secrets and variables**, then **Actions**.
3. Select **New repository secret**.
4. Add `CLOUDFLARE_API_TOKEN` with the token value.
5. Add `CLOUDFLARE_ACCOUNT_ID` with the account ID.

With the GitHub CLI:

```sh
gh secret set CLOUDFLARE_API_TOKEN --repo <owner>/<repo>
gh secret set CLOUDFLARE_ACCOUNT_ID --repo <owner>/<repo>
```

Each command asks for the value, so it does not land in your shell history.

### Option B: organization secrets

Use this for an organization such as `oriz-co`. You add the secrets once, and every chosen repo can use them.

1. Open the organization on GitHub.
2. Go to **Settings**, then **Secrets and variables**, then **Actions**.
3. Select **New organization secret**.
4. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. Under **Repository access**, choose **Private and public repositories** or pick the repos by name.

With the GitHub CLI:

```sh
gh secret set CLOUDFLARE_API_TOKEN --org <org> --visibility all
gh secret set CLOUDFLARE_ACCOUNT_ID --org <org> --visibility all
```

Personal accounts such as `chirag127` have no organization secrets. Use repo secrets there.

## Step 2: Add the caller workflow

Copy `.github/workflows/examples/deploy-pages.yml` from this repo into the target repo as `.github/workflows/deploy-pages.yml`. Then set `project-name`.

```yaml
name: Deploy project site

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  deployments: write

jobs:
  site:
    uses: chirag127/project-pages/.github/workflows/deploy-site.yml@main
    with:
      project-name: my-repo
    secrets:
      CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
```

The caller must grant `deployments: write`. A reusable workflow cannot get more permissions than its caller gives it. The workflow uses that permission to create a GitHub Deployment for each upload.

The target repo also needs a `site.config.json`. See the README and `schema/site.config.schema.json`.

## Inputs

| Input | Required | Default | Meaning |
| --- | --- | --- | --- |
| `project-name` | yes | none | Cloudflare Pages project name. The site is served at `https://<project-name>.pages.dev`. Use 1 to 58 lowercase letters, digits or hyphens. |
| `config` | no | `site.config.json` | Config path, relative to the caller repo root. |
| `production-branch` | no | `main` | Branch that deploys to production. Used when the workflow creates the project. |
| `create-project` | no | `true` | Create the Pages project when it does not exist. Set `false` to fail instead. |
| `submodules` | no | `'false'` | Check out caller submodules: `'false'`, `'true'` or `'recursive'`. Umbrella repos with submodule projects need `'recursive'`. |
| `pages-ref` | no | `main` | Git ref of this repo to build with. Pin a tag or commit for repeatable builds. |

## Outputs

| Output | Meaning |
| --- | --- |
| `deployment-url` | URL of this deployment. |
| `alias-url` | Branch alias URL, when Cloudflare sets one. |

## Stay under the free plan

The Cloudflare Pages free plan allows 100 projects and 500 builds a month per account. Uploads from GitHub Actions count against the build limit.

- Give each umbrella repo one Pages project. Its `site.config.json` lists every subproject, so one deploy builds them all.
- Keep the `paths` filter from the example, so pushes that do not change the site do not deploy.
- Do not deploy on every pull request unless you need previews.

## Troubleshooting

- `Set the CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID secrets`: a secret is missing, or the caller did not pass it in the `secrets:` block. For organization secrets, check that the repo has access.
- `Cloudflare API returned HTTP 403`: the token lacks the Cloudflare Pages Edit permission, or it is for another account.
- `Config file not found`: the `config` input does not match a file in the caller repo.
- `Resource not accessible by integration` when creating the GitHub Deployment: the caller workflow does not grant `deployments: write`.
- Pull requests from forks get no secrets, so their deploy job fails at the first step. This is expected.
