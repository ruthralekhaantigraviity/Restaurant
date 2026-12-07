import { initSubscriptionScheduler } from './services/subscriptionCronService.js';
import { processDeliveryFallbacks } from './utils/deliveryDiscoveryHelper.js';
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';

import connectDB from './config/db.js';
import mongoose from 'mongoose';
import { initWebSocket } from './config/websocket.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';

import authRoutes from './routes/authRoutes.js';
import restaurantRoutes from './routes/restaurantRoutes.js';
import branchRoutes from './routes/branchRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import menuRoutes from './routes/menuRoutes.js';
import superAdminRoutes from './routes/superAdminRoutes.js';
import tableRoutes from './routes/tableRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import userRoutes from './routes/userRoutes.js';
import roleRoutes from './routes/roleRoutes.js';
import reservationRoutes from './routes/reservationRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import supplierRoutes from './routes/supplierRoutes.js';
import offerRoutes from './routes/offerRoutes.js';
import taxRoutes from './routes/taxRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import planRoutes from './routes/planRoutes.js';
import serviceRequestRoutes from './routes/serviceRequestRoutes.js';
import expenseRoutes from './routes/expenseRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import deliveryRoutes from './routes/deliveryRoutes.js';
import inquiryRoutes from './routes/inquiryRoutes.js';
import billingDemoRoutes from './routes/billingDemoRoutes.js';
import kotRoutes from './routes/kotRoutes.js';
import tipRoutes from './routes/tipRoutes.js';
import testimonialRoutes from './routes/testimonialRoutes.js';
import customerReviewRoutes from './routes/customerReviewRoutes.js';
import Plan from './models/Plan.js';

// Load env vars
dotenv.config();

process.on('uncaughtException', (err) => {
    console.error('[Backend Uncaught Exception]:', err.stack || err.message);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('[Backend Unhandled Rejection]:', reason);
});

const app = express();

// Universal CORS setup for Vercel, Render, localhost, and all custom domains
app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else {
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    const reqHeaders = req.headers['access-control-request-headers'];
    res.setHeader(
        'Access-Control-Allow-Headers',
        reqHeaders || 'Content-Type, Authorization, X-Requested-With, Accept, Origin, Access-Control-Request-Method, Access-Control-Request-Headers, cache-control, pragma, x-staff-portal, x-restaurant-id, x-branch-id'
    );
    
    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }
    next();
});

app.use(cors({
    origin: (origin, callback) => callback(null, true),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Access-Control-Request-Method', 'Access-Control-Request-Headers', 'cache-control', 'pragma', 'x-staff-portal', 'x-restaurant-id', 'x-branch-id'],
    optionsSuccessStatus: 204
}));

app.use(express.json({
    limit: '50mb',
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(cookieParser());

// Ensure MongoDB is connected on serverless (Vercel) invocations
app.use(async (req, res, next) => {
    if (req.path === '/health' || req.path === '/api/health') return next();
    if (mongoose.connection.readyState === 1) return next();
    try {
        await connectDB();
    } catch (err) {
        console.error('DB connect middleware error:', err.message);
    }
    next();
});

app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/plans', (req, res) => {
    res.redirect(301, '/api/plans');
});

app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api', (req, res) => {
    res.status(200).json({ status: 'ok', message: 'Restaurant SaaS API Root Service' });
});

// Routes (checkSubscriptionAccess runs inside routers after protect so req.user is guaranteed populated)
app.use('/api/auth', authRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/taxes', taxRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/users', userRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/tables', tableRoutes);
app.use('/api/plans', planRoutes);
app.use('/api/service-requests', serviceRequestRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/delivery', deliveryRoutes);
app.use('/api/auth/delivery', deliveryRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/billing-demos', billingDemoRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/kot', kotRoutes);
app.use('/api/tips', tipRoutes);
app.use('/api/testimonials', testimonialRoutes);
app.use('/api/customer-reviews', customerReviewRoutes);

const PORT = process.env.PORT || 5000;
const __dirname = path.resolve();
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/uploads', express.static(path.join(__dirname, 'backend', 'uploads')));
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));
app.use('/uploads', express.static(path.join(process.cwd(), 'backend', 'uploads')));

app.get('/', (req, res) => {
    res.status(200).json({ status: 'ok', message: 'Restaurant SaaS API is running live' });
});

// Serve frontend dist fallback ONLY if non-API route and dist exists
const frontendDistPath = path.join(__dirname, '../frontend-restaurant/dist');
if (fs.existsSync(frontendDistPath)) {
    app.use(express.static(frontendDistPath));
    app.get(/(.*)/, (req, res, next) => {
        if (req.originalUrl.startsWith('/api')) return next();
        res.sendFile(path.resolve(frontendDistPath, 'index.html'));
    });
}

app.use(notFound);
app.use(errorHandler);

const server = http.createServer(app);

if (!process.env.VERCEL) {
    initWebSocket(server);

    // Bind port immediately on process start (dual-stack IPv4 + IPv6 for localhost & Render)
    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
        
        // Connect to MongoDB Atlas asynchronously
        connectDB().then(async () => {

            // Start background trial expiration & reminder scheduler
            initSubscriptionScheduler();

            // Start 5-minute Type A -> Type B delivery fallback processor
            setInterval(processDeliveryFallbacks, 30 * 1000);

            try {
                const count = await Plan.countDocuments();
                if (count === 0) {
                    await Plan.insertMany([
                        { name: 'Basic', monthlyPrice: 2999, yearlyPrice: 2399, branchesLimit: 1, staffLimit: 5, features: ['1 Branch', 'Basic POS Billing', 'QR Ordering', 'Email Support'], isActive: true },
                        { name: 'Pro', monthlyPrice: 5999, yearlyPrice: 4799, branchesLimit: 3, staffLimit: 9999, features: ['Up to 3 Branches', 'Kitchen Display System', 'Online Ordering', 'Advanced Analytics', 'Priority Support'], isActive: true },
                        { name: 'Enterprise', monthlyPrice: 12999, yearlyPrice: 10399, branchesLimit: 9999, staffLimit: 9999, features: ['Unlimited Branches', 'Custom APIs & Webhooks', 'Dedicated Account Manager', 'SLA Guarantee', 'White-label Branding'], isActive: true }
                    ]);
                }
            } catch (e) {
                console.error('Plan initialization warning:', e.message);
            }
        }).catch(err => {
            console.error('MongoDB Atlas connection error on startup:', err.message);
        });

        // Self-Ping Keep-Alive service for Render container internal loop
        setInterval(() => {
            http.get(`http://127.0.0.1:${PORT}/api/health`, (res) => {
                // Keep local process loop active
            }).on('error', () => {
                // Silently swallow network glitches
            });
        }, 2 * 60 * 1000);
    });
}

export default app;
