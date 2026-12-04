'use strict';

const { createHandler, createUpstashStore } = require('../lib/trail-presence');

const configured = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);
const handler = createHandler({
  store: configured ? createUpstashStore({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  }) : null,
  mode: 'Upstash Redis'
});

module.exports = handler;
