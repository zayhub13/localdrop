FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY public ./public
COPY server.js ./
USER node
ENV PORT=3030
EXPOSE 3030
CMD ["node", "server.js"]
