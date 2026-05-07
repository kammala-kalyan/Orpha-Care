require("dotenv").config();
const mongoose = require("mongoose");
const GuidanceStatic = require("../models/GuidanceStatic");

const MONGODB_URI = process.env.MONGO_URI || "mongodb://localhost:27017/orphacare";

const staticData = [
  {
    title: "What are Rare Diseases?",
    description: "Rare diseases affect a small percentage of the population. Globally, there are 7000+ rare diseases.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`,
    order: 1
  },
  {
    title: "Causes",
    description: "Around 70–80% of rare diseases are genetic. They can be inherited or caused by new mutations.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12c4-8 10-8 14 0s10 8 6 16"/><path d="M22 12c-4-8-10-8-14 0S-2 20 2 28"/><line x1="6" y1="8" x2="10" y2="12"/><line x1="14" y1="16" x2="18" y2="20"/><line x1="4" y1="14" x2="8" y2="18"/><line x1="16" y1="6" x2="20" y2="10"/></svg>`,
    order: 2
  },
  {
    title: "Challenges in India",
    description: "Late diagnosis, high treatment costs, limited specialists, lack of awareness and data gaps are major challenges.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    order: 3
  },
  {
    title: "Importance of Early Diagnosis",
    description: "Early detection can improve treatment outcomes, reduce complications and enhance quality of life.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
    order: 4
  },
  {
    title: "Government & Awareness (India)",
    description: "India's National Policy for Rare Diseases (NPRD) aims to provide financial support, promote research and spread awareness.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
    order: 5
  },
  {
    title: "Real Examples",
    description: "Examples include MPS I, X-linked Adrenoleukodystrophy (ALD), Gaucher Disease and many others.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`,
    order: 6
  },
  {
    title: "How OrphaCare Helps",
    description: "We help users understand rare diseases, explore symptoms and get guidance for early awareness.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`,
    order: 7
  },
  {
    title: "Disclaimer",
    description: "This platform provides educational guidance only. It is not a medical diagnosis. Please consult a healthcare professional.",
    icon: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    order: 8
  }
];

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log("Connected to MongoDB for seeding static guidance data.");
    await GuidanceStatic.deleteMany({});
    console.log("Cleared existing static data.");
    await GuidanceStatic.insertMany(staticData);
    console.log("Successfully seeded 8 static educational cards.");
    process.exit(0);
  })
  .catch(err => {
    console.error("Seeding failed:", err);
    process.exit(1);
  });
