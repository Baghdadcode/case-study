# syntax=docker/dockerfile:1

# ---- build: install all deps and compile TypeScript ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime: production deps + compiled JS only, run as non-root ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# AWS Lambda runs this same image. The Lambda Web Adapter starts as a Lambda extension and forwards
# each API Gateway event to this server as a plain HTTP request. Only Lambda starts extensions, so
# Docker Compose and ECS ignore the file. See docs/architecture.md#running-on-aws.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
# Amazon RDS CA bundle, for TLS with certificate checks to RDS / RDS Proxy (NODE_EXTRA_CA_CERTS on AWS).
ADD https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
RUN chmod 644 /etc/ssl/certs/rds-global-bundle.pem

# The official image ships an unprivileged "node" user.
USER node
EXPOSE 3000

# Exec form: node gets SIGTERM directly (compose adds a tiny init via `init: true`).
CMD ["node", "dist/server.js"]
