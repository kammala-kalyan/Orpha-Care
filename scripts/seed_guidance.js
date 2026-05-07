require('dotenv').config();
const mongoose = require('mongoose');
const xlsx = require('xlsx');
const Guidance = require('../models/Guidance');

async function seedData() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/orphacare');
    console.log('✅ MongoDB connected');

    // Read Excel file
    const workbook = xlsx.readFile('diseases_domain_symptoms.xlsx');
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(sheet);

    // Parse and normalize data
    const guidanceDocs = data.map(row => {
      // Handle potential variations in column names gracefully
      const diseaseName = row['DISEASE'] || row['disease'] || row['Disease Name'] || '';
      const category = row['DOMAIN'] || row['category'] || row['Category'] || 'General';
      const symptomsStr = row['SYMPTOM'] || row['symptoms'] || row['Symptoms'] || '';
      
      const symptoms = symptomsStr
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0);

      return {
        diseaseName: diseaseName.trim(),
        category: category.trim(),
        symptoms: symptoms
      };
    }).filter(doc => doc.diseaseName); // Ensure we don't insert empty rows

    // Clear existing data
    await Guidance.deleteMany({});
    console.log('🗑️  Cleared existing Guidance data');

    // Insert new data
    await Guidance.insertMany(guidanceDocs);
    console.log(`🌱 Successfully seeded ${guidanceDocs.length} guidance records`);

    process.exit(0);
  } catch (error) {
    console.error('❌ Error seeding data:', error);
    process.exit(1);
  }
}

seedData();
