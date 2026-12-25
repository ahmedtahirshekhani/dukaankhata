export {};

const { MongoClient } = require('mongodb');
require('dotenv').config({ path: '.env.local' });

const uri = process.env.MONGODB_URL;
const dbName = process.env.MONGODB_DB_NAME;

async function main() {
  if (!uri) {
    console.error("MONGODB_URL is missing in .env.local");
    process.exit(1);
  }

  const client = new MongoClient(uri);

  try {
    await client.connect();
    console.log("Connected successfully to MongoDB.");

    const db = client.db(dbName);
    const configsCollection = db.collection('configurations');
    const usersCollection = db.collection('users');
    const shopsCollection = db.collection('shops');
    const modulesCollection = db.collection('modules');

    // 1. Update ALL existing configurations to have is_Whatsapp_enable: true
    const updateResult = await configsCollection.updateMany(
      {},
      { $set: { is_Whatsapp_enable: true, updated_at: new Date() } }
    );
    console.log(`Updated ${updateResult.modifiedCount} existing configurations (matched ${updateResult.matchedCount}).`);

    // 2. Ensure all users have a configuration document with is_Whatsapp_enable: true
    const users = await usersCollection.find({}).toArray();
    let createdUserConfigs = 0;
    for (const user of users) {
      const exists = await configsCollection.findOne({ user_id: user._id });
      if (!exists) {
        await configsCollection.insertOne({
          user_id: user._id,
          is_counterSale_enable: false,
          is_AI_Chat_Enable: true,
          is_Whatsapp_enable: true,
          created_at: new Date(),
          updated_at: new Date(),
        });
        createdUserConfigs++;
      }
    }
    console.log(`Created ${createdUserConfigs} missing user configurations.`);

    // 3. Ensure all shops have a configuration document with is_Whatsapp_enable: true
    const shops = await shopsCollection.find({}).toArray();
    let createdShopConfigs = 0;
    for (const shop of shops) {
      const exists = await configsCollection.findOne({ user_id: shop._id });
      if (!exists) {
        await configsCollection.insertOne({
          user_id: shop._id,
          is_counterSale_enable: false,
          is_AI_Chat_Enable: true,
          is_Whatsapp_enable: true,
          created_at: new Date(),
          updated_at: new Date(),
        });
        createdShopConfigs++;
      }
    }
    console.log(`Created ${createdShopConfigs} missing shop configurations.`);

    // 4. Ensure whatsapp module is active
    await modulesCollection.updateOne(
      { code: 'whatsapp' },
      { $set: { code: 'whatsapp', name: 'WhatsApp Integration', isActive: true } },
      { upsert: true }
    );
    console.log(`WhatsApp module marked as active.`);

    console.log("\n✅ WhatsApp is now switched on for ALL users and shops in MongoDB!");
  } catch (error) {
    console.error("Error enabling WhatsApp for users:", error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

main();
