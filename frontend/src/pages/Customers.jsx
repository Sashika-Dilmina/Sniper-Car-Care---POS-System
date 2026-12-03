import { useEffect, useState, Component } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from '../config/axios';
import toast from 'react-hot-toast';
import VehiclePlatePreview from '../components/VehiclePlatePreview';
import SearchableSelect from '../components/SearchableSelect';
import BathaqueQRModal from '../components/BathaqueQRModal';
import { downloadBathaqueCardImage } from '../utils/bathaqueQrExport';
import { useAuth } from '../context/AuthContext';

class CustomerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('CustomerErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 bg-red-50 border border-red-200 rounded-2xl text-center space-y-4 my-6">
          <div className="text-4xl">⚠️</div>
          <h2 className="text-xl font-bold text-red-800">Customers List Display Issue</h2>
          <p className="text-xs text-red-600">
            {this.state.error?.message || 'A temporary display issue occurred.'}
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
              }}
              className="px-4 py-2 bg-gray-700 text-white rounded-xl font-bold text-xs"
            >
              Reset View
            </button>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="px-4 py-2 bg-red-600 text-white rounded-xl font-bold text-xs"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const CustomersContent = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [checkinCustomer, setCheckinCustomer] = useState(null);
  const [checkinForm, setCheckinForm] = useState({
    customer_id: '',
    name: '',
    phone: '',
    vehicle_plate: '',
    vehicle_type: 'Saloon',
    province: 'Dubai',
    notes: 'Camera offline - manual scan'
  });

  // Filter states
  const [filters, setFilters] = useState({
    vehicle_type: 'all',
    payment_type: 'all',
    sort_orders: 'all',
    sort_loyalty: 'all'
  });

  useEffect(() => {
    fetchCustomers();
    
    const interval = setInterval(() => {
      fetchCustomers(true);
    }, 7000);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const fetchCustomers = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();

      if (filters.vehicle_type !== 'all') params.append('vehicle_type', filters.vehicle_type);
      if (filters.payment_type !== 'all') params.append('payment_type', filters.payment_type);
      if (filters.sort_orders !== 'all') params.append('sort_orders', filters.sort_orders);
      if (filters.sort_loyalty !== 'all') params.append('sort_loyalty', filters.sort_loyalty);

      const response = await axios.get(`/api/customers?${params.toString()}`);
      setCustomers(response.data.customers);
    } catch (error) {
      // Don't show toast error on silent background updates to avoid annoying the user
      if (!silent) toast.error('Failed to load customers');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleFilterChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setSearchTerm('');
    setFilters({
      vehicle_type: 'all',
      payment_type: 'all',
      sort_orders: 'all',
      sort_loyalty: 'all'
    });
  };

  const handleDelete = async (customerId, customerName) => {
    const reason = window.prompt(`Please enter the reason for deleting customer "${customerName}":`);
    if (reason === null) return; // Cancelled
    if (reason.trim() === '') {
      toast.error('Deletion cancelled. A reason is required.');
      return;
    }
    
    try {
      await axios.delete(`/api/customers/${customerId}`, { data: { reason } });
      toast.success('Customer deleted successfully');
      fetchCustomers();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete customer');
    }
  };

  const exportToExcel = () => {
    try {
      // Create CSV content
      const headers = ['ID', 'Name', 'Phone', 'Vehicle Plate', 'Vehicle Type', 'Orders', 'Loyalty Points', 'Payment Type'];
      const csvContent = [
        headers.join(','),
        ...filteredCustomers.map(customer => [
          customer.id,
          `"${customer.name}"`,
          customer.phone || 'N/A',
          customer.vehicle_plate,
          customer.vehicle_type,
          customer.total_orders || 0,
          customer.loyalty_points || 0,
          customer.last_payment_method || 'N/A'
        ].join(','))
      ].join('\n');

      // Create blob and download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', `customers_${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast.success('Customers exported to CSV successfully');
    } catch (error) {
      toast.error('Failed to export customers');
      console.error('Export error:', error);
    }
  };

  const filteredCustomers = (customers || []).filter(customer => {
    if (!customer || typeof customer !== 'object') return false;
    if (!searchTerm || typeof searchTerm !== 'string' || !searchTerm.trim()) return true;

    try {
      const rawSearch = String(searchTerm).trim().toLowerCase();
      const cleanSearch = rawSearch.replace(/[^a-z0-9]/g, '');

      const name = String(customer.name || '').toLowerCase();
      const phone = String(customer.phone || '').toLowerCase();
      const phoneClean = phone.replace(/[^0-9]/g, '');
      const plate = String(customer.vehicle_plate || '').toLowerCase();
      const plateClean = plate.replace(/[^a-z0-9]/g, '');
      const province = String(customer.province || '').toLowerCase();
      const custId = String(customer.id || '');

      // Check customer ID match
      if (custId === rawSearch || custId.includes(rawSearch)) return true;

      // Check name match
      if (name.includes(rawSearch)) return true;

      // Check phone match (raw or numeric only)
      if (phone.includes(rawSearch) || (phoneClean && cleanSearch && phoneClean.includes(cleanSearch))) return true;

      // Check plate match (raw substring or space-insensitive match)
      if (plate.includes(rawSearch) || (plateClean && cleanSearch && plateClean.includes(cleanSearch))) return true;

      // Check province match
      if (province.includes(rawSearch)) return true;

      return false;
    } catch (err) {
      console.error('Error filtering customer:', err);
      return false;
    }
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filters]);

  const totalPages = Math.ceil(filteredCustomers.length / pageSize) || 1;
  const paginatedCustomers = filteredCustomers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [selectedQrCustomer, setSelectedQrCustomer] = useState(null);
  const [showBathaqueQrModal, setShowBathaqueQrModal] = useState(false);
  const [plateCodes, setPlateCodes] = useState([]);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    phone: '+9715',
    bathaque_id: '',
    emirate: '',
    plate_code: '',
    plate_number: '',
    vehicle_type: 'Saloon'
  });

  // Fetch plate codes dynamically based on selected Emirate
  useEffect(() => {
    const fetchPlateCodes = async () => {
      try {
        const response = await axios.get(`/api/vehicle-registration/plate-codes/${newCustomer.emirate}`);
        const codes = response.data.codes || [];
        setPlateCodes(codes);
        
        // Reset code if invalid or change to empty
        if (newCustomer.emirate && !codes.includes(newCustomer.plate_code)) {
          setNewCustomer(prev => ({
            ...prev,
            plate_code: ''
          }));
        }
      } catch (error) {
        console.error('Failed to load plate codes:', error);
      }
    };
    
    if (showAddModal && newCustomer.emirate) {
      fetchPlateCodes();
    } else {
      setPlateCodes([]);
    }
  }, [newCustomer.emirate, showAddModal]);

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    
    const isNoVehicle = newCustomer.emirate === 'Garage' || newCustomer.emirate === 'Sniper car care' || newCustomer.emirate === 'APEX Protection Car Care';
    if (!newCustomer.name || !newCustomer.phone || !newCustomer.emirate || (!isNoVehicle && !newCustomer.plate_number)) {
      toast.error('Please fill in all required fields');
      return;
    }

    // Phone validation: numbers only, 9-15 digits
    const cleanPhone = newCustomer.phone.replace(/[^0-9]/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 15) {
      toast.error('Phone number must contain between 9 and 15 digits');
      return;
    }

    try {
      const payload = {
        ...newCustomer,
        bathaque_id: newCustomer.bathaque_id ? newCustomer.bathaque_id.trim().toUpperCase() : null,
        phone: cleanPhone
      };
      if (isNoVehicle) {
        payload.plate_code = '';
        payload.plate_number = `${newCustomer.emirate} - ${cleanPhone}`;
      }

      await axios.post('/api/anpr/register', payload);
      toast.success('Customer registered successfully!');
      setShowAddModal(false);
      setNewCustomer({
        name: '',
        phone: '+9715',
        bathaque_id: '',
        emirate: '',
        plate_code: '',
        plate_number: '',
        vehicle_type: 'Saloon'
      });
      fetchCustomers();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to add customer');
    }
  };

  const handleOpenCheckin = (customer) => {
    setCheckinCustomer(customer);
    setCheckinForm({
      customer_id: customer.id,
      name: customer.name || '',
      phone: customer.phone || '+9715',
      vehicle_plate: customer.vehicle_plate || '',
      vehicle_type: customer.vehicle_type || 'Saloon',
      province: customer.province || 'Dubai',
      notes: 'Camera offline - manual scan'
    });
    setShowCheckinModal(true);
  };

  const handleCheckinSubmit = async (e) => {
    e.preventDefault();
    try {
      const response = await axios.post('/api/anpr/manual-checkin', checkinForm);
      toast.success(response.data.message || 'Manual check-in completed!');
      setShowCheckinModal(false);
      fetchCustomers();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to perform check-in');
    }
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center no-print">
        <h1 className="text-3xl font-bold text-gray-800">Customers</h1>
        <div className="flex gap-3">
          {user?.role === 'admin' && (
            <button
              onClick={exportToExcel}
              className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center gap-2"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Export to Excel
            </button>
          )}
          <button
            onClick={() => setShowQRModal(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition flex items-center gap-2 shadow-md"
            title="Show registration QR code printouts"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 00-1 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
            </svg>
            Registration QR
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition flex items-center gap-2 shadow-lg"
          >
            <span className="text-xl">+</span> Add New Customer
          </button>
        </div>
      </div>

      {/* Add Customer Modal */}
      {/* Add Customer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="bg-primary-600 p-5 text-white text-center">
              <h2 className="text-2xl font-bold">Register New Customer</h2>
              <p className="text-primary-100 text-sm mt-1">UAE Vehicle & Owner Information</p>
            </div>
            <form onSubmit={handleAddSubmit} className="p-6 space-y-4 max-h-[85vh] overflow-y-auto">
              <div className="space-y-4">
                {/* Customer Name */}
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={newCustomer.name}
                    onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none"
                    placeholder="Ahmed Al Mansoori"
                  />
                </div>

                {/* Telephone Number */}
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Telephone Number *</label>
                  <input
                    type="tel"
                    required
                    value={newCustomer.phone}
                    onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none"
                    placeholder="+971501234567"
                  />
                  <p className="text-xs text-gray-400 mt-1">Numbers only, minimum 9 digits</p>
                </div>

                {/* Bathaque ID */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-sm font-bold text-gray-700">Bathaque ID (Optional)</label>
                    <span className="text-[11px] text-red-600 font-bold">Multi-Vehicle Loyalty</span>
                  </div>
                  <input
                    type="text"
                    value={newCustomer.bathaque_id}
                    onChange={(e) => setNewCustomer({ ...newCustomer, bathaque_id: e.target.value.toUpperCase() })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none font-mono font-bold tracking-wider uppercase text-red-600"
                    placeholder="e.g. BQ10293847"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">Shared ID for multiple vehicles to pool wash stamps together.</p>
                </div>

                {/* Vehicle Model / Type */}
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Vehicle Model *</label>
                  <select
                    value={newCustomer.vehicle_type}
                    onChange={(e) => setNewCustomer({ ...newCustomer, vehicle_type: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none notranslate"
                    translate="no"
                  >
                    <option value="Saloon">Saloon</option>
                    <option value="4x4">4x4</option>
                  </select>
                </div>

                <div className="border-t pt-4">
                  <h3 className="text-md font-bold text-gray-800 mb-3">Vehicle Registration</h3>
                  
                  <div className="grid grid-cols-2 gap-4">
                    {/* Emirate Dropdown */}
                    <div>
                      <label className="block text-xs font-bold text-gray-600 mb-1">Emirate *</label>
                      <select
                        value={newCustomer.emirate}
                        onChange={(e) => setNewCustomer({ ...newCustomer, emirate: e.target.value })}
                        className="w-full px-3 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none text-sm"
                        required
                      >
                        <option value="">Select Emirate</option>
                        <option value="Dubai">Dubai</option>
                        <option value="Abu Dhabi">Abu Dhabi</option>
                        <option value="Sharjah">Sharjah</option>
                        <option value="Ajman">Ajman</option>
                        <option value="Umm Al Quwain">Umm Al Quwain</option>
                        <option value="Ras Al Khaimah">Ras Al Khaimah</option>
                        <option value="Fujairah">Fujairah</option>
                        <option value="Garage">Garage</option>
                        <option value="APEX Protection Car Care">APEX Protection Car Care</option>
                      </select>
                    </div>

                    {/* Plate Code Dropdown */}
                    {!(newCustomer.emirate === 'Garage' || newCustomer.emirate === 'Sniper car care' || newCustomer.emirate === 'APEX Protection Car Care') && (
                      <div>
                        <label className="block text-xs font-bold text-gray-600 mb-1">Plate Code *</label>
                        <SearchableSelect
                          options={plateCodes}
                          value={newCustomer.plate_code}
                          onChange={(val) => setNewCustomer({ ...newCustomer, plate_code: val })}
                          disabled={plateCodes.length === 0}
                        />
                      </div>
                    )}
                  </div>

                  {/* Plate Number Input */}
                  {!(newCustomer.emirate === 'Garage' || newCustomer.emirate === 'Sniper car care' || newCustomer.emirate === 'APEX Protection Car Care') && (
                    <div className="mt-3">
                      <label className="block text-xs font-bold text-gray-600 mb-1">Plate Number *</label>
                      <input
                        type="text"
                        required={!(newCustomer.emirate === 'Garage' || newCustomer.emirate === 'Sniper car care' || newCustomer.emirate === 'APEX Protection Car Care')}
                        value={newCustomer.plate_number}
                        onChange={(e) => setNewCustomer({ ...newCustomer, plate_number: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() })}
                        className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none font-mono"
                        placeholder="12345"
                      />
                    </div>
                  )}
                </div>

                {/* Plate Preview */}
                {!(newCustomer.emirate === 'Garage' || newCustomer.emirate === 'Sniper car care' || newCustomer.emirate === 'APEX Protection Car Care') && (
                  <VehiclePlatePreview 
                    emirate={newCustomer.emirate} 
                    plateCode={newCustomer.plate_code} 
                    plateNumber={newCustomer.plate_number} 
                  />
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 font-bold transition text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-3 bg-primary-600 text-white rounded-xl hover:bg-primary-700 font-bold transition shadow-lg shadow-primary-200 text-sm"
                >
                  Save Registration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Check-in Modal */}
      {showCheckinModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="bg-primary-600 p-6 text-white text-center">
              <h2 className="text-2xl font-bold">Manual Vehicle Check-In</h2>
              <p className="text-primary-100 text-sm mt-1">
                For customer {checkinForm.name} ({checkinForm.vehicle_plate})
              </p>
            </div>
            <form onSubmit={handleCheckinSubmit} className="p-6 space-y-4">
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Customer Name</label>
                  <input
                    type="text"
                    required
                    value={checkinForm.name}
                    onChange={(e) => setCheckinForm({ ...checkinForm, name: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none"
                    placeholder="Customer name"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Phone Number (971...)</label>
                  <input
                    type="tel"
                    required
                    value={checkinForm.phone}
                    onChange={(e) => setCheckinForm({ ...checkinForm, phone: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none"
                    placeholder="+971XXXXXXXXX"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Vehicle Plate</label>
                    <input
                      type="text"
                      required
                      value={checkinForm.vehicle_plate}
                      onChange={(e) => setCheckinForm({ ...checkinForm, vehicle_plate: e.target.value.toUpperCase() })}
                      className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none font-mono"
                      placeholder="DXB123"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Vehicle Type</label>
                    <select
                      value={checkinForm.vehicle_type}
                      onChange={(e) => setCheckinForm({ ...checkinForm, vehicle_type: e.target.value })}
                      className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none notranslate"
                      translate="no"
                    >
                      <option value="Saloon">Saloon</option>
                      <option value="4x4">4x4</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Province</label>
                  <input
                    type="text"
                    value={checkinForm.province}
                    onChange={(e) => setCheckinForm({ ...checkinForm, province: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none"
                    placeholder="e.g. Dubai"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Check-in Note / Comment *</label>
                  <textarea
                    required
                    value={checkinForm.notes}
                    onChange={(e) => setCheckinForm({ ...checkinForm, notes: e.target.value })}
                    className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none h-20 resize-none"
                    placeholder="e.g., Gate camera failed, manually scanned at entrance."
                  />
                </div>
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCheckinModal(false)}
                  className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-3 bg-primary-600 text-white rounded-xl hover:bg-primary-700 font-bold transition shadow-lg shadow-primary-200"
                >
                  Check-in & SMS
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="bg-white p-4 rounded-lg shadow no-print">
        <div className="flex gap-4">
          <input
            type="text"
            placeholder="Search by name or vehicle plate..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`px-4 py-2 border rounded-lg flex items-center gap-2 transition-colors ${showFilters ? 'bg-primary-50 border-primary-500 text-primary-600' : 'hover:bg-gray-50'
              }`}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
            </svg>
            Filters
          </button>
        </div>
      </div>

      {/* Filters Panel */}
      {showFilters && (
        <div className="bg-white p-6 rounded-lg shadow no-print">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold text-gray-800">Filter Customers</h3>
            <button
              onClick={resetFilters}
              className="text-sm text-primary-600 hover:underline"
            >
              Reset Filters
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Vehicle Type Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Vehicle Type
              </label>
              <select
                value={filters.vehicle_type}
                onChange={(e) => handleFilterChange('vehicle_type', e.target.value)}
                className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 notranslate"
                translate="no"
              >
                <option value="all">All Types</option>
                <option value="4x4">4x4</option>
                <option value="Saloon">Saloon</option>
              </select>
            </div>

            {/* Payment Type Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Payment Type Used
              </label>
              <select
                value={filters.payment_type}
                onChange={(e) => handleFilterChange('payment_type', e.target.value)}
                className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">All Payment Types</option>
                <option value="card">Card</option>
                <option value="cash">Cash</option>
                <option value="credit">Credit</option>
              </select>
            </div>

            {/* Sort by Orders */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Sort by Orders
              </label>
              <select
                value={filters.sort_orders}
                onChange={(e) => handleFilterChange('sort_orders', e.target.value)}
                className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">No Sorting</option>
                <option value="asc">Least Orders First</option>
                <option value="desc">Most Orders First</option>
              </select>
            </div>

            {/* Sort by Loyalty Points */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Sort by Loyalty Points
              </label>
              <select
                value={filters.sort_loyalty}
                onChange={(e) => handleFilterChange('sort_loyalty', e.target.value)}
                className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <option value="all">No Sorting</option>
                <option value="asc">Lowest Points First</option>
                <option value="desc">Highest Points First</option>
              </select>
            </div>
          </div>

          {/* Active Filters Display */}
          {(filters.vehicle_type !== 'all' || filters.payment_type !== 'all' ||
            filters.sort_orders !== 'all' || filters.sort_loyalty !== 'all') && (
              <div className="mt-4 pt-4 border-t">
                <div className="flex flex-wrap gap-2 items-center">
                  <span className="text-sm text-gray-600">Active filters:</span>
                  {filters.vehicle_type !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-blue-100 text-blue-800 text-sm rounded-full capitalize">
                      Vehicle: {filters.vehicle_type}
                      <button
                        onClick={() => handleFilterChange('vehicle_type', 'all')}
                        className="ml-1 hover:bg-blue-200 rounded-full p-0.5 transition-colors"
                        title="Remove filter"
                      >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </span>
                  )}
                  {filters.payment_type !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-green-100 text-green-800 text-sm rounded-full capitalize">
                      Payment: {filters.payment_type}
                      <button
                        onClick={() => handleFilterChange('payment_type', 'all')}
                        className="ml-1 hover:bg-green-200 rounded-full p-0.5 transition-colors"
                        title="Remove filter"
                      >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </span>
                  )}
                  {filters.sort_orders !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-purple-100 text-purple-800 text-sm rounded-full">
                      Sorted by Orders: {filters.sort_orders === 'asc' ? 'Ascending' : 'Descending'}
                      <button
                        onClick={() => handleFilterChange('sort_orders', 'all')}
                        className="ml-1 hover:bg-purple-200 rounded-full p-0.5 transition-colors"
                        title="Remove filter"
                      >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </span>
                  )}
                  {filters.sort_loyalty !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-yellow-100 text-yellow-800 text-sm rounded-full">
                      Sorted by Points: {filters.sort_loyalty === 'asc' ? 'Ascending' : 'Descending'}
                      <button
                        onClick={() => handleFilterChange('sort_loyalty', 'all')}
                        className="ml-1 hover:bg-yellow-200 rounded-full p-0.5 transition-colors"
                        title="Remove filter"
                      >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </span>
                  )}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Results Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden no-print">
        <div className="px-6 py-4 border-b bg-gray-50">
          <p className="text-sm text-gray-600">
            Showing <span className="font-semibold text-gray-900">{filteredCustomers.length}</span> customer{filteredCustomers.length !== 1 ? 's' : ''}
          </p>
        </div>

        {filteredCustomers.length > 0 ? (
          <>
            <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Phone</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Bathaque ID</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Vehicle Plate</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Vehicle Type</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Payment Type</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Orders</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Loyalty & Stamps</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {paginatedCustomers.map((customer, index) => (
                  <tr key={customer.id ? `cust-${customer.id}` : `cust-idx-${index}`} className={`hover:bg-gray-50 ${customer.is_deleted === 1 ? 'opacity-60 bg-red-50/20' : ''}`}>
                    <td className="px-6 py-4 whitespace-nowrap font-medium text-gray-900">
                      <span>{String(customer.name || '')}</span>
                      {customer.is_deleted === 1 && (
                        <span className="block text-xs text-red-500 font-medium italic mt-0.5">
                          Deleted (Reason: {String(customer.delete_reason || 'N/A')})
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap"><span translate="no" className="notranslate">{String(customer.phone || 'N/A')}</span></td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {customer.bathaque_id ? (
                        <span className="px-2.5 py-1 text-xs font-mono font-bold rounded-lg bg-red-50 text-red-600 border border-red-200">
                          {customer.bathaque_id}
                        </span>
                      ) : (
                        <span className="text-gray-400 text-xs italic">N/A</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap font-mono notranslate" translate="no"><span translate="no" className="notranslate">{String(customer.vehicle_plate || '')}</span></td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="px-2 py-1 text-xs rounded-full bg-blue-100 text-blue-800 capitalize notranslate" translate="no">
                        {String(customer.vehicle_type || 'Saloon')}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {customer.last_payment_method ? (
                        <span className={`px-2 py-1 text-xs rounded-full capitalize notranslate ${String(customer.last_payment_method) === 'cash' ? 'bg-green-100 text-green-800' :
                            String(customer.last_payment_method) === 'card' ? 'bg-purple-100 text-purple-800' :
                              String(customer.last_payment_method) === 'credit' ? 'bg-orange-100 text-orange-800' :
                                'bg-gray-100 text-gray-800'
                          }`} translate="no">
                          {String(customer.last_payment_method)}
                        </span>
                      ) : (
                        <span className="text-gray-400 text-xs" translate="no">No orders</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">{customer.total_orders || 0}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <span className="px-2 py-1 text-xs rounded-full bg-yellow-100 text-yellow-800 w-max">
                          {customer.loyalty_points || 0} pts
                        </span>
                        {(() => {
                          const totalStamps = Number(customer.wash_stamps) || 0;
                          const pendingFree = customer.pending_free_washes ?? Math.floor(totalStamps / 5);
                          const cycleStamps = totalStamps % 5;
                          return (
                            <span className={`px-2 py-1 text-xs rounded-full w-max font-bold ${
                              pendingFree > 0 ? 'bg-green-100 text-green-800 border border-green-300' : 'bg-indigo-100 text-indigo-800'
                            }`}>
                              {pendingFree > 0
                                ? `🎁 ${pendingFree} Free Pending · ${cycleStamps}/5`
                                : `${cycleStamps}/5 Stamps`}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        {customer.is_deleted !== 1 && (
                          <>
                            <button
                              onClick={() => handleOpenCheckin(customer)}
                              className="text-primary-600 hover:text-primary-800 transition-colors"
                              title="Manual Check-in / Scan"
                            >
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                              </svg>
                            </button>
                             <button
                              onClick={() => navigate(`/sales?customer_id=${customer.id}`)}
                              className="text-indigo-600 hover:text-indigo-800 transition-colors"
                              title="Book Service / POS Sale"
                            >
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                              </svg>
                            </button>
                            {customer.bathaque_id && (
                              <>
                                <button
                                  onClick={() => {
                                    setSelectedQrCustomer(customer);
                                    setShowBathaqueQrModal(true);
                                  }}
                                  className="text-gray-700 hover:text-red-600 transition-colors p-1 hover:bg-gray-100 rounded-lg"
                                  title="View & Print Bathaque QR Pass"
                                >
                                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                                  </svg>
                                </button>
                                <button
                                  onClick={async () => {
                                    try {
                                      toast.loading('Generating QR Image...', { id: 'download-qr' });
                                      await downloadBathaqueCardImage(customer);
                                      toast.success('Loyalty Pass Image downloaded!', { id: 'download-qr' });
                                    } catch (e) {
                                      toast.error('Failed to download QR image', { id: 'download-qr' });
                                    }
                                  }}
                                  className="text-gray-700 hover:text-emerald-600 transition-colors p-1 hover:bg-emerald-50 rounded-lg"
                                  title="Download Bathaque QR Pass (PNG Image)"
                                >
                                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                  </svg>
                                </button>
                              </>
                            )}
                          </>
                        )}
                        <Link
                          to={`/customers/${customer.id}`}
                          className="text-blue-600 hover:text-blue-800 transition-colors"
                          title="View Details"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        </Link>
                        {customer.is_deleted !== 1 && (
                          <Link
                            to={`/customers/${customer.id}/edit`}
                            className="text-green-600 hover:text-green-800 transition-colors"
                            title="Edit Customer"
                          >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </Link>
                        )}
                        {user?.role === 'admin' && customer.is_deleted !== 1 && (
                          <button
                            onClick={() => handleDelete(customer.id, customer.name)}
                            className="text-red-600 hover:text-red-800 transition-colors"
                            title="Delete Customer"
                          >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {filteredCustomers.length > pageSize && (
            <div className="px-6 py-3 border-t border-gray-200 bg-gray-50 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-gray-500">
                Showing <span className="font-bold text-gray-800">{(currentPage - 1) * pageSize + 1}</span> to <span className="font-bold text-gray-800">{Math.min(currentPage * pageSize, filteredCustomers.length)}</span> of <span className="font-bold text-gray-800">{filteredCustomers.length}</span> customers
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  Previous
                </button>
                <span className="text-xs text-gray-600 px-2 font-medium">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
          <div className="px-6 py-12 text-center">
            <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
            <p className="mt-2 text-gray-600">No customers found matching your filters</p>
            <button
              onClick={resetFilters}
              className="mt-4 text-primary-600 hover:underline text-sm"
            >
              Clear all filters
            </button>
          </div>
        )}
      </div>
      {/* QR Codes Flyer Modal */}
      {showQRModal && (
        <div className="fixed inset-0 bg-black bg-opacity-55 flex items-center justify-center z-[100] p-4 overflow-y-auto print-overlay">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full overflow-hidden animate-in fade-in zoom-in duration-200">
            {/* Modal Header */}
            <div className="bg-blue-600 p-5 text-white flex justify-between items-center no-print">
              <div>
                <h2 className="text-2xl font-bold">Printable Registration QR Code Flyer</h2>
                <p className="text-blue-100 text-sm mt-1">Hang this flyer in your service lobby for customer self-registration</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-white text-blue-700 rounded-lg hover:bg-blue-50 font-bold transition flex items-center gap-2"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                  </svg>
                  Print Flyer
                </button>
                <button
                  onClick={() => setShowQRModal(false)}
                  className="px-4 py-2 bg-blue-750 text-white rounded-lg hover:bg-blue-800 transition"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Printable Flyer Area */}
            <div className="p-8 bg-gray-100 flex justify-center overflow-y-auto max-h-[75vh] print-wrapper">
              <div
                id="printable-qr-flyer"
                className="bg-white p-8 border-[6px] border-black rounded-3xl max-w-2xl w-full text-center space-y-6 shadow-md"
                style={{ fontFamily: "'Outfit', 'Inter', sans-serif" }}
              >
                {/* Style sheet specifically to hide everything else on print */}
                <style dangerouslySetInnerHTML={{__html: `
                  @media print {
                    .no-print {
                      display: none !important;
                    }
                    body {
                      background: white !important;
                      color: black !important;
                      margin: 0 !important;
                      padding: 0 !important;
                      -webkit-print-color-adjust: exact;
                      print-color-adjust: exact;
                    }
                    .print-overlay {
                      position: absolute !important;
                      left: 0 !important;
                      top: 0 !important;
                      width: 100% !important;
                      height: auto !important;
                      background: white !important;
                      padding: 0 !important;
                      margin: 0 !important;
                      overflow: visible !important;
                      display: block !important;
                      z-index: auto !important;
                    }
                    .print-overlay > div {
                      box-shadow: none !important;
                      border: none !important;
                      max-width: 100% !important;
                      width: 100% !important;
                      margin: 0 !important;
                      padding: 0 !important;
                      background: white !important;
                    }
                    .print-wrapper {
                      padding: 0 !important;
                      background: white !important;
                      max-height: none !important;
                      overflow: visible !important;
                      display: block !important;
                    }
                    #printable-qr-flyer {
                      border: 5px solid black !important;
                      box-shadow: none !important;
                      margin: 0 auto !important;
                      padding: 16px 24px !important;
                      page-break-inside: avoid !important;
                      width: 100% !important;
                      max-width: 580px !important;
                      height: auto !important;
                    }
                  }
                `}} />

                {/* Brand Header */}
                <div className="space-y-2">
                  <span className="text-center leading-tight block">
                    <span className="block text-4xl font-black italic tracking-tight text-black">APEX</span>
                    <span className="block text-xs font-bold text-red-600 tracking-[0.2em] uppercase mt-1">Protection Car Care</span>
                  </span>
                  <div className="h-0.5 bg-red-600 w-16 mx-auto rounded-full mt-3"></div>
                </div>

                {/* Call to Action */}
                <div className="space-y-1">
                  <h3 className="text-2xl font-black tracking-tight text-gray-900">SCAN TO REGISTER YOUR VEHICLE</h3>
                  <p className="text-gray-650 text-xs max-w-md mx-auto">
                    Skip the queue! Scan the QR code below matching your vehicle type to register details directly in our database.
                  </p>
                </div>

                {/* Single QR Code Container */}
                <div className="flex flex-col items-center justify-center pt-2">
                  <div className="border-2 border-gray-250 p-6 rounded-2xl bg-gray-50 flex flex-col items-center space-y-3 shadow-sm max-w-[280px]">
                    <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-inner">
                      <img
                        src="https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=http://saloon.snipercarcare.com/register"
                        alt="Registration QR Code"
                        className="w-44 h-44"
                      />
                    </div>
                    <span className="text-[11px] font-bold text-gray-600 tracking-wide">Saloon & 4x4 / SUV</span>
                  </div>
                </div>

                {/* Footer Info */}
                <div className="pt-4 border-t border-gray-200 text-[10px] font-bold text-gray-500 tracking-wide uppercase">
                  Thank you for choosing APEX Protection Car Care!
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bathaque Loyalty QR Pass Modal */}
      {showBathaqueQrModal && selectedQrCustomer && (
        <BathaqueQRModal
          customer={selectedQrCustomer}
          onClose={() => {
            setShowBathaqueQrModal(false);
            setSelectedQrCustomer(null);
          }}
        />
      )}
    </div>
  );
};

const Customers = () => (
  <CustomerErrorBoundary>
    <CustomersContent />
  </CustomerErrorBoundary>
);

export default Customers;


