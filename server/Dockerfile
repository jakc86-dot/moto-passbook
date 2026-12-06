FROM node:24-slim
WORKDIR /app
COPY server/handover.mjs ./server/handover.mjs
ENV HOST=0.0.0.0 PORT=19007 HANDOVER_DB_PATH=/data/handovers.sqlite
RUN mkdir /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 19007
CMD ["node", "server/handover.mjs"]
