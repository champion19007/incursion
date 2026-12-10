# Deploying Incursion

Every option runs the same backend, `apps/edge` (a Cloudflare Worker), and serves the web app
from it.

| Where                     | How                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Cloudflare (hosted build) | `pnpm --filter=edge deploy:production`; see [docs/operations.md](../docs/operations.md).                           |
| One Linux server (Docker) | [docker/](docker/): `install.sh` and the `incursion` command; see [docs/self-hosting.md](../docs/self-hosting.md). |
| Kubernetes                | [helm/incursion](helm/incursion/); see [docs/self-hosting.md](../docs/self-hosting.md).                            |
