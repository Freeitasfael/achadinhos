FROM mcr.microsoft.com/playwright:v1.65.2-noble
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV TZ=America/Sao_Paulo
CMD ["npm","run","serve"]
