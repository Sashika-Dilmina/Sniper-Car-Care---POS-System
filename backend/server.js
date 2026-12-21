const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');

// Load env vars
dotenv.config();

// Import routes
const authRoutes = require('./routes/authRoutes');
const customerRoutes = require('./routes/customerRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const anprRoutes = require('./routes/anprRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const serviceRoutes = require('./routes/serviceRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const mockRoutes = require('./routes/mockRoutes');
const publicRoutes = require('./routes/publicRoutes');
const vipBookingRoutes = require('./routes/vipBookingRoutes');
const vehicleRegistrationRoutes = require('./routes/vehicleRegistrationRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const creditRoutes = require('./routes/creditRoutes');
const registerRoutes = require('./routes/registerRoutes');
const bathaqueRoutes = require('./routes/bathaqueRoutes');
const appleWalletRoutes = require('./routes/appleWalletRoutes');
const { ensureAppleWalletTables } = require('./services/appleWalletService');
const { startFtpServer } = require('./services/ftpServer');
const { startFileWatcher } = require('./services/anprWatcher');
const runSoftDeleteMigrations = require('./utils/automaticMigration');


// Initialize app
const app = express();

// Middleware
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  process.env.CUSTOMER_WEBSITE_URL || 'http://localhost:4000',
  'http://localhost:4001'
];

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(null, true); // Allow all origins for development
    }
  },
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static files from uploads directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'Sniper Car Care API is running',
    timestamp: new Date().toISOString()
  });
});

// Public API Routes (no authentication)
app.use('/api/public', publicRoutes);
app.use('/api/apple-wallet', appleWalletRoutes);
app.use('/api/vip', vipBookingRoutes);

// Protected API Routes (require authentication)
app.use('/api/auth', authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/anpr', anprRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/mock', mockRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/credits', creditRoutes);
app.use('/api/registers', registerRoutes);
app.use('/api/vehicle-registration', vehicleRegistrationRoutes);
app.use('/api/bathaque', bathaqueRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📝 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🌐 API: http://localhost:${PORT}/api`);
  
  // Run automatic migrations for soft delete columns
  try {
    await runSoftDeleteMigrations();
    await ensureAppleWalletTables();
  } catch (migErr) {
    console.error('❌ Failed to run soft-delete column migrations:', migErr);
  }
  
  // Start ANPR FTP-based services
  try {
    startFtpServer();
    startFileWatcher();
  } catch (error) {
    console.error('❌ Failed to start ANPR background services:', error);
  }
});


