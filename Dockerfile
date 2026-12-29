# Gears Studio: the built site, served by nginx, which sends the API's addresses on to the Gears
# server (Gears.Server's image), so a browser sees one address for both.
#
#   docker build -t gears-studio .
#
# Settings:
#   GEARS_SERVER         the server's host and port (server:8080)
#   GEARS_TRUSTED_PROXY  a reverse proxy in front of this: its address, or its network
#                        (172.16.0.0/12), whose X-Forwarded-For and X-Forwarded-Proto are believed

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . ./
# Node's own heap limit depends on the machine's memory, and is too small for this build on one with 12 GB.
RUN NODE_OPTIONS=--max-old-space-size=4096 npm run build -- --outDir dist

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/dist /usr/share/nginx/html
# The image's entrypoint fills these into the template; the resolvers are the container's own.
ENV GEARS_SERVER=server:8080 \
    GEARS_TRUSTED_PROXY=127.0.0.1 \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
EXPOSE 8080
