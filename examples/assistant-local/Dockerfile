FROM node:22-alpine
WORKDIR /app
COPY package.json config.mjs modele.mjs indexer.mjs recherche.mjs serveur.mjs ./
COPY public ./public
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "serveur.mjs"]
