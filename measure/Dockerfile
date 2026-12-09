FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
ARG CHROME_VERSION=158.0.8127.107
ARG SITEONE_VERSION=2.5.1
# The musl build: the glibc one needs glibc 2.39, and bookworm has 2.36.
ARG SITEONE_SHA256=bd96b9502563aea2581fc248625871e69b60d7f1bb68a484f226c551c73706fd
ENV CHROME_VERSION=${CHROME_VERSION} SITEONE_VERSION=${SITEONE_VERSION}
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 tini tzdata ca-certificates curl unzip fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 \
      libcairo2 libcups2 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0 libnspr4 libnss3 libpango-1.0-0 \
      libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
RUN npx @puppeteer/browsers install chrome@${CHROME_VERSION} --path /opt/chrome \
 && ln -s "$(find /opt/chrome -name chrome -type f | head -1)" /usr/local/bin/chrome
ENV CHROME_PATH=/usr/local/bin/chrome
RUN curl -fsSL -o /tmp/siteone.tgz \
      https://github.com/janreges/siteone-crawler/releases/download/v${SITEONE_VERSION}/siteone-crawler-v${SITEONE_VERSION}-linux-musl-x64.tar.gz \
 && echo "${SITEONE_SHA256}  /tmp/siteone.tgz" | sha256sum -c - \
 && mkdir /opt/siteone && tar -xzf /tmp/siteone.tgz -C /opt/siteone && rm /tmp/siteone.tgz \
 && ln -s "$(find /opt/siteone -name siteone-crawler -type f)" /usr/local/bin/siteone-crawler
COPY lab.mjs ./
RUN node -e 'const fs=require("fs"); const v=n=>JSON.parse(fs.readFileSync("node_modules/"+n+"/package.json")).version; \
      console.log(JSON.stringify({chrome:process.env.CHROME_VERSION, lighthouse:v("lighthouse"), axe_core:v("axe-core"), siteone:process.env.SITEONE_VERSION, node:process.versions.node}))' > versions.json \
 && python3 -c 'import json,sys; d=json.load(open("versions.json")); d["python"]=sys.version.split()[0]; json.dump(d,open("versions.json","w"))'
COPY server.py ./
COPY hobbes/tools hobbes/tools
# SiteOne writes its cache under ./tmp, and the job runs as node.
RUN mkdir /app/tmp && chown node:node /app/tmp
USER node
EXPOSE 8080
# tini as PID 1 reaps the Chrome processes that outlive their parents.
ENTRYPOINT ["tini", "--"]
CMD ["python3", "server.py"]
