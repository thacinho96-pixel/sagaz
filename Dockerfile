# Node + SQLite + persistent disk. NOT serverless Workers/Pages without rework.
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
# do NOT bake .env or data into the image; provide secrets via platform env vars, mount a volume at /data
RUN mkdir -p /data
ENV FTB_DATA_DIR=/data
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
