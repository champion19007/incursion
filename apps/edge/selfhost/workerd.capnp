# Incursion on workerd (self-hosted). Paths are the container's; override them when running
# elsewhere with `-d static=<web build> -d data=<data dir>` and `-s http=<addr>`.
# Settings come from environment variables (see docs/self-hosting.md); unset ones are left out.

using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "main", worker = .app),
    # The web app build (apps/web/build/client), read-only.
    (name = "static", disk = (path = "/app/static")),
    # Every Durable Object's SQLite database: users, workspaces, files. Back this up.
    (name = "data", disk = (path = "/data", writable = true)),
    # Outbound HTTPS: email (Resend, Gmail), Google sign-in, webhooks to GitHub and others.
    (name = "internet", network = (allow = ["public"], tlsOptions = (trustBrowserCas = true))),
  ],
  sockets = [(name = "http", address = "*:8080", http = (), service = "main")],
);

const app :Workerd.Worker = (
  modules = [(name = "entry.js", esModule = embed "dist/entry.js")],
  compatibilityDate = "2026-10-15",
  durableObjectNamespaces = [
    (className = "AuthDO", uniqueKey = "incursion-auth", enableSql = true),
    (className = "WorkspaceDO", uniqueKey = "incursion-workspace", enableSql = true),
    (className = "FilesDO", uniqueKey = "incursion-files", enableSql = true),
    (className = "CronDO", uniqueKey = "incursion-cron", enableSql = true),
  ],
  durableObjectStorage = (localDisk = "data"),
  globalOutbound = "internet",
  bindings = [
    (name = "AUTH", durableObjectNamespace = "AuthDO"),
    (name = "WORKSPACE", durableObjectNamespace = "WorkspaceDO"),
    (name = "FILES_STORE", durableObjectNamespace = "FilesDO"),
    (name = "CRON", durableObjectNamespace = "CronDO"),
    (name = "STATIC", service = "static"),

    (name = "APP_ORIGIN", fromEnvironment = "APP_ORIGIN"),
    (name = "CLIENT_IP_HEADER", fromEnvironment = "CLIENT_IP_HEADER"),
    (name = "SESSION_SECRET", fromEnvironment = "SESSION_SECRET"),
    (name = "RSA_SIGNING_KEY", fromEnvironment = "RSA_SIGNING_KEY"),
    (name = "RSA_SIGNING_KEY_PREVIOUS", fromEnvironment = "RSA_SIGNING_KEY_PREVIOUS"),
    (name = "RSA_SEALING_KEY", fromEnvironment = "RSA_SEALING_KEY"),
    (name = "RSA_SEALING_KEY_PREVIOUS", fromEnvironment = "RSA_SEALING_KEY_PREVIOUS"),
    (name = "SOURCE_URL", fromEnvironment = "SOURCE_URL"),
    (name = "INSTANCE_ADMIN_EMAILS", fromEnvironment = "INSTANCE_ADMIN_EMAILS"),
    (name = "ALLOW_SIGNUP", fromEnvironment = "ALLOW_SIGNUP"),
    (name = "ALLOW_GOOGLE_SIGNUP", fromEnvironment = "ALLOW_GOOGLE_SIGNUP"),
    (name = "PASSWORD_ITERATIONS", fromEnvironment = "PASSWORD_ITERATIONS"),
    (name = "MAIL_MODE", fromEnvironment = "MAIL_MODE"),
    (name = "MAIL_FROM", fromEnvironment = "MAIL_FROM"),
    (name = "MAIL_DAILY_LIMIT", fromEnvironment = "MAIL_DAILY_LIMIT"),
    (name = "RESEND_API_KEY", fromEnvironment = "RESEND_API_KEY"),
    (name = "ALERT_EMAIL_TO", fromEnvironment = "ALERT_EMAIL_TO"),
    (name = "GOOGLE_CLIENT_ID", fromEnvironment = "GOOGLE_CLIENT_ID"),
    (name = "GOOGLE_CLIENT_SECRET", fromEnvironment = "GOOGLE_CLIENT_SECRET"),
    (name = "GITHUB_OAUTH_CLIENT_ID", fromEnvironment = "GITHUB_OAUTH_CLIENT_ID"),
    (name = "GITHUB_OAUTH_CLIENT_SECRET", fromEnvironment = "GITHUB_OAUTH_CLIENT_SECRET"),
    (name = "GITLAB_OAUTH_CLIENT_ID", fromEnvironment = "GITLAB_OAUTH_CLIENT_ID"),
    (name = "GITLAB_OAUTH_CLIENT_SECRET", fromEnvironment = "GITLAB_OAUTH_CLIENT_SECRET"),
    (name = "VAPID_PUBLIC_KEY", fromEnvironment = "VAPID_PUBLIC_KEY"),
    (name = "VAPID_PRIVATE_KEY", fromEnvironment = "VAPID_PRIVATE_KEY"),
    (name = "PROVISIONING_KEY", fromEnvironment = "PROVISIONING_KEY"),
  ],
);
