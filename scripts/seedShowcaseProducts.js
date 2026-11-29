/**
 * Seeds 10 already-verified showcase products so the public marketplace does
 * not look empty. Every product is approved and has a matching approved
 * inspection report, so it renders as "Verified" on the buyer-facing website.
 *
 * These listings are tagged `showcase: true` and are excluded from the admin
 * verification queue, so they never need (or consume) the Inspection Officer.
 *
 * Run: npm run seed:showcase
 * Re-running replaces the previous showcase products.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('../src/models/User');
const Listing = require('../src/models/Listing');
const Inspection = require('../src/models/Inspection');

const days = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

const SELLER_EMAIL = 'showcase.seller@olxauction.com';

const showcaseProducts = [
  {
    showcaseKey: 'showcase-iphone-15-pro-max',
    title: 'Apple iPhone 15 Pro Max 256GB Natural Titanium',
    description:
      'PTA approved, box packed, 100% genuine. Complete accessories included. Battery health 100%.',
    category: 'products',
    subcategory: 'Mobiles',
    condition: 'new',
    city: 'Karachi',
    images: [
      'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 450000,
    daysLeft: 5,
  },
  {
    showcaseKey: 'showcase-macbook-pro-m3',
    title: 'Apple MacBook Pro 14 M3 Pro 18GB 512GB',
    description:
      'Sealed box with Apple warranty, ideal for developers and designers. Space Black finish.',
    category: 'products',
    subcategory: 'Computers & Laptops',
    condition: 'new',
    city: 'Lahore',
    images: [
      'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 620000,
    daysLeft: 6,
  },
  {
    showcaseKey: 'showcase-samsung-oled-tv',
    title: 'Samsung 65" OLED 4K Smart TV S90C (2024)',
    description:
      'Brand new with 3-year warranty, premium picture quality and Dolby Atmos sound.',
    category: 'products',
    subcategory: 'Electronics',
    condition: 'new',
    city: 'Islamabad',
    images: [
      'https://images.unsplash.com/photo-1593359677879-a4bb92f829d1?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 520000,
    daysLeft: 4,
  },
  {
    showcaseKey: 'showcase-playstation-5',
    title: 'Sony PlayStation 5 Slim Disc Edition 1TB',
    description:
      'Sealed pack with official warranty. Includes one DualSense controller and all cables.',
    category: 'products',
    subcategory: 'Gaming',
    condition: 'new',
    city: 'Karachi',
    images: [
      'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 165000,
    daysLeft: 6,
  },
  {
    showcaseKey: 'showcase-canon-eos-r6',
    title: 'Canon EOS R6 Mark II Mirrorless Camera Body',
    description:
      'Brand new in box, 24MP full-frame sensor, ideal for professional photo and video work.',
    category: 'products',
    subcategory: 'Cameras',
    condition: 'new',
    city: 'Islamabad',
    images: [
      'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 510000,
    daysLeft: 8,
  },
  {
    showcaseKey: 'showcase-sheesham-dining-set',
    title: 'Handcrafted Sheesham Dining Set (8 Seater)',
    description:
      'Pure Chiniot rosewood craftsmanship with tempered glass top. Hand finished and polished.',
    category: 'products',
    subcategory: 'Furniture',
    condition: 'new',
    city: 'Peshawar',
    images: [
      'https://images.unsplash.com/photo-1615066390971-03e4e1c36ddf?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 125000,
    daysLeft: 5,
  },
  {
    showcaseKey: 'showcase-toyota-corolla-2021',
    title: 'Toyota Corolla 2021 Altis Grande 1.8 CVT',
    description:
      'First owner, genuine condition, complete service history and original paint throughout.',
    category: 'vehicles',
    subcategory: 'Cars',
    condition: 'used',
    city: 'Karachi',
    images: [
      'https://images.unsplash.com/photo-1621007947382-bb3c3994e3fb?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 4200000,
    daysLeft: 3,
  },
  {
    showcaseKey: 'showcase-honda-civic-2022',
    title: 'Honda Civic 2022 Oriel 1.5 Turbo',
    description:
      'Single owner, bumper to bumper original, maintained at authorised dealership.',
    category: 'vehicles',
    subcategory: 'Cars',
    condition: 'used',
    city: 'Lahore',
    images: [
      'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 6850000,
    daysLeft: 7,
  },
  {
    showcaseKey: 'showcase-house-bahria-town',
    title: '5 Marla House in Bahria Town Phase 8',
    description:
      'Double storey house with 3 bedrooms, modern kitchen, corner plot and clear documentation.',
    category: 'properties',
    subcategory: 'Houses',
    condition: 'used',
    city: 'Rawalpindi',
    images: [
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 15500000,
    daysLeft: 9,
  },
  {
    showcaseKey: 'showcase-plot-dha-lahore',
    title: '10 Marla Residential Plot in DHA Phase 6',
    description:
      'Possession available, all dues cleared, ideal location close to park and commercial area.',
    category: 'properties',
    subcategory: 'Plots',
    condition: 'new',
    city: 'Lahore',
    images: [
      'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=800&q=80',
    ],
    startingPrice: 9500000,
    daysLeft: 8,
  },
];

const approvedReport = (listing, sellerId) => {
  const now = new Date();
  return {
    listing: listing._id,
    seller: sellerId,
    inspector: null,
    status: 'approved',
    inspectionMethod: 'digital_review',
    inspectionDate: now,
    completedAt: now,
    reportSubmittedAt: now,
    productCondition: 'good',
    verificationResults: {
      productDetails: true,
      description: true,
      images: true,
      specifications: true,
      condition: true,
      authenticity: true,
      sellerInformation: true,
    },
    defects: [],
    issues: [],
    inspectionNotes: 'Showcase product, verified by OLX inspection standards.',
    recommendation: 'approve',
    statusHistory: [
      {
        status: 'pending',
        note: 'Listing submitted by seller',
        changedAt: now,
      },
      {
        status: 'assigned',
        note: 'Queued for verification',
        changedAt: now,
      },
      {
        status: 'in_progress',
        note: 'Verification started',
        changedAt: now,
      },
      {
        status: 'approved',
        note: 'Listing approved after inspection',
        changedAt: now,
      },
    ],
  };
};

(async () => {
  if (process.env.NODE_ENV === 'production') {
    console.log('Showcase seeding is disabled in production.');
    process.exit(0);
  }

  // Local SRV lookups can fail, so allow an explicit direct connection string.
  const uri = process.env.MONGODB_URL_DIRECT || process.env.MONGODB_URL;
  if (!uri) {
    console.error('MONGODB_URL (or MONGODB_URL_DIRECT) is not set.');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB for showcase seeding');

  let seller = await User.findOne({ email: SELLER_EMAIL });
  if (!seller) {
    seller = await User.create({
      name: 'OLX Showcase Seller',
      email: SELLER_EMAIL,
      phone: '03001234567',
      password: await bcrypt.hash(`showcase-${Date.now()}`, 12),
      role: 'seller',
      status: 'active',
      walletBalance: 0,
    });
    console.log('Created showcase seller account');
  } else if (seller.role !== 'seller') {
    seller.role = 'seller';
    await seller.save();
  }

  const oldListings = await Listing.find({ showcase: true }).select('_id');
  if (oldListings.length) {
    const ids = oldListings.map((l) => l._id);
    await Inspection.deleteMany({ listing: { $in: ids } });
    await Listing.deleteMany({ _id: { $in: ids } });
    console.log(`Removed ${ids.length} previous showcase listings`);
  }

  let created = 0;
  for (const product of showcaseProducts) {
    const listing = await Listing.create({
      seller: seller._id,
      showcase: true,
      showcaseKey: product.showcaseKey,
      title: product.title,
      description: product.description,
      category: product.category,
      subcategory: product.subcategory,
      condition: product.condition,
      city: product.city,
      images: product.images,
      startingPrice: product.startingPrice,
      currentBid: 0,
      highestBidder: null,
      bids: [],
      endsAt: days(product.daysLeft),
      auctionDurationDays: 5,
      verified: true,
      inspectionScore: 100,
      inspectionDetails: {
        engineTransmission: 100,
        bodyFrame: 100,
        brakesSuspension: 100,
        interiorElectrical: 100,
        legalDocumentation: 'Reviewed and approved by an OLX Inspector',
      },
      status: 'approved',
    });

    await Inspection.create(approvedReport(listing, seller._id));
    created += 1;
  }

  console.log(
    `Showcase seeding complete: ${created} verified products published for the website.`
  );
  process.exit(0);
})().catch((err) => {
  console.error('Showcase seeding error:', err);
  process.exit(1);
});
