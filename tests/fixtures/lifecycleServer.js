import { startServer } from '../../server/index.js';

const result = await startServer({ port: Number(process.env.NEXUSTAVERN_SERVER_PORT), host: '127.0.0.1', reclaim: false });
process.send({ ready: true, port: result.server.address().port });