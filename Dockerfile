# Node.js base image, pnpm comes from corepack (version pinned by the
# "packageManager" field of package.json). Node 25+ no longer ships corepack:
# install it from npm first.
# see all versions at https://hub.docker.com/_/node/tags
ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

WORKDIR /usr/src/app

RUN npm install -g corepack@0.37.0 && corepack enable
# since v11, `pnpm run` installs first when node_modules looks out of date;
# here the dependencies only come from the install stage
ENV pnpm_config_verify_deps_before_run=false
RUN apt update && apt install -y openssl


# install dependencies into temp directory
# this will cache them and speed up future builds
FROM base AS install

RUN mkdir -p /tmp/dev

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml /tmp/dev/
RUN cd /tmp/dev && pnpm install --frozen-lockfile --ignore-scripts

# install with --prod (exclude devDependencies)
RUN mkdir -p /tmp/prod
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml /tmp/prod/
RUN cd /tmp/prod && pnpm install --frozen-lockfile --prod --ignore-scripts  && chmod -R 755 node_modules && chown -R node:node node_modules

# copy node_modules from temp directory
# then copy all (non-ignored) project files into the image
FROM base AS prerelease

COPY --from=install /tmp/dev/node_modules node_modules
COPY . .

ENV NODE_ENV=production

RUN pnpm run build

RUN chmod -R 777 /usr/src/app/.next/cache

# copy production dependencies and source code into final image
FROM base AS release

COPY --from=install /tmp/prod/node_modules node_modules
COPY --from=prerelease /usr/src/app/.next .next
COPY --from=prerelease /usr/src/app/public public
COPY --from=prerelease /usr/src/app/src src
COPY --from=prerelease /usr/src/app/package.json .

# fetch the pnpm version pinned in package.json now, not at container start:
# corepack fetches the package, the first run of pnpm fetches its binary
RUN corepack install && pnpm --version

ENV NODE_ENV=production
ENV PATH=/usr/src/app/node_modules/.bin:$PATH

USER root

EXPOSE 3000/tcp
ENTRYPOINT [ "pnpm", "run", "start" ]
