const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;

async function connectTestDB() {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test_secret';
  delete process.env.BREVO_API_KEY;
  delete process.env.SMTP_HOST;
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
}

async function clearDB() {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
}

async function closeTestDB() {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
  if (mongod) await mongod.stop();
}

module.exports = { connectTestDB, clearDB, closeTestDB };
