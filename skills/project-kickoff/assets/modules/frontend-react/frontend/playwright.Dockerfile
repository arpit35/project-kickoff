# The Linux in which the browser tests make and compare their pictures (scripts/playwright-docker.ts). Fonts and their
# smoothing differ between systems, so only pictures from one and the same image can be compared to the last pixel.
#
# An example until K6 sets it: the tag has the version of @playwright/test in package.json, with the digest of that tag,
# looked up then (docker buildx imagetools inspect mcr.microsoft.com/playwright:v<version>-noble). An update changes the
# package and this line together, and the pictures with them. The script refuses two different versions.
FROM mcr.microsoft.com/playwright:v1.64.1-noble@sha256:7852dc5a7d72f5fe458a597d690f6c42fbc8e9e26ddfa95f8e6ef552558d9bbf

# Newer Node comes without corepack, which provides the pnpm version that package.json names.
# renovate: datasource=npm depName=corepack
ARG COREPACK_VERSION=0.36.0
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN npm install --global corepack@${COREPACK_VERSION} && corepack enable pnpm
# Where the run installs its packages: more than one folder when one workspace holds the whole repository, and the script
# names them. On Linux it runs with the number of whoever starts it, so they are open to all.
ARG PACKAGE_FOLDERS=frontend/node_modules
RUN mkdir -p /work && cd /work && mkdir -p ${PACKAGE_FOLDERS} && chmod 1777 ${PACKAGE_FOLDERS}
USER pwuser
