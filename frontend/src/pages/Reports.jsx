import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';

const Reports = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(user?.role === 'admin' ? (tabParam || 'daily') : 'registers');

  useEffect(() => {
    if (user?.role === 'admin') {
      if (tabParam) {
        setActiveTab(tabParam);
      }
    } else {
      setActiveTab('registers');
    }
  }, [tabParam, user]);

  // Daily Summary State
  const [dailyDate, setDailyDate] = useState(new Date().toISOString().split('T')[0]);
  const [dailyReport, setDailyReport] = useState(null);
  const [dailyLoading, setDailyLoading] = useState(false);

  // Credit Report State
  const [creditStartDate, setCreditStartDate] = useState('');
  const [creditEndDate, setCreditEndDate] = useState('');
  const [creditReport, setCreditReport] = useState(null);
  const [creditLoading, setCreditLoading] = useState(false);

  // Payment Type State
  const [paymentStartDate, setPaymentStartDate] = useState('');
  const [paymentEndDate, setPaymentEndDate] = useState('');
  const [paymentReport, setPaymentReport] = useState(null);
  const [paymentLoading, setPaymentLoading] = useState(false);

  // Customer Wise State
  const [customerStartDate, setCustomerStartDate] = useState('');
  const [customerEndDate, setCustomerEndDate] = useState('');
  const [customerReport, setCustomerReport] = useState(null);
  const [customerLoading, setCustomerLoading] = useState(false);

  // Supplier Payment State
  const [supplierStartDate, setSupplierStartDate] = useState('');
  const [supplierEndDate, setSupplierEndDate] = useState('');
  const [supplierReport, setSupplierReport] = useState(null);
  const [supplierLoading, setSupplierLoading] = useState(false);

  // Purchases State
  const [purchaseStartDate, setPurchaseStartDate] = useState('');
  const [purchaseEndDate, setPurchaseEndDate] = useState('');
  const [purchaseReport, setPurchaseReport] = useState(null);
  const [purchaseLoading, setPurchaseLoading] = useState(false);

  // Profit & Loss State
  const [plStartDate, setPlStartDate] = useState('');
  const [plEndDate, setPlEndDate] = useState('');
  const [plReport, setPlReport] = useState(null);
  const [plLoading, setPlLoading] = useState(false);

  // Stock Report State
  const [stockStartDate, setStockStartDate] = useState('');
  const [stockEndDate, setStockEndDate] = useState('');
  const [stockReport, setStockReport] = useState(null);
  const [stockReportMeta, setStockReportMeta] = useState({ filtered: false, period: null, summary: null });
  const [stockLoading, setStockLoading] = useState(false);

  // Commission Report State
  const [commissionStartDate, setCommissionStartDate] = useState('');
  const [commissionEndDate, setCommissionEndDate] = useState('');
  const [commissionReport, setCommissionReport] = useState(null);
  const [commissionLoading, setCommissionLoading] = useState(false);

  // Service Sales Report State
  const [serviceSalesStartDate, setServiceSalesStartDate] = useState('');
  const [serviceSalesEndDate, setServiceSalesEndDate] = useState('');
  const [serviceSalesReport, setServiceSalesReport] = useState(null);
  const [serviceSalesLoading, setServiceSalesLoading] = useState(false);

  // Cash Register Sessions State
  const [registers, setRegisters] = useState([]);
  const [loadingRegisters, setLoadingRegisters] = useState(false);
  const [selectedRegisterReport, setSelectedRegisterReport] = useState(null);
  const [loadingRegisterReport, setLoadingRegisterReport] = useState(false);
  const [sharing, setSharing] = useState(false);
  const printRegisterId = searchParams.get('print_register_id');

  const formatRegisterDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    
    const day = d.getDate();
    let suffix = 'th';
    if (day === 1 || day === 21 || day === 31) suffix = 'st';
    else if (day === 2 || day === 22) suffix = 'nd';
    else if (day === 3 || day === 23) suffix = 'rd';
    
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    
    return `${day}${suffix} ${month}, ${year} ${hours}:${minutes} ${ampm}`;
  };

  useEffect(() => {
    if (printRegisterId) {
      fetchRegisterReport(printRegisterId);
    }
  }, [printRegisterId]);

  useEffect(() => {
    if (printRegisterId && selectedRegisterReport && selectedRegisterReport.register_id === parseInt(printRegisterId)) {
      const handleAfterPrint = () => {
        const newParams = new URLSearchParams(window.location.search);
        if (newParams.has('print_register_id')) {
          newParams.delete('print_register_id');
          setSearchParams(newParams);
        }
        window.removeEventListener('afterprint', handleAfterPrint);
      };

      const timer = setTimeout(() => {
        window.addEventListener('afterprint', handleAfterPrint);
        window.print();
      }, 1000);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('afterprint', handleAfterPrint);
      };
    }
  }, [selectedRegisterReport, printRegisterId, setSearchParams]);

  const fetchRegistersList = async () => {
    setLoadingRegisters(true);
    try {
      const response = await axios.get('/api/registers/list');
      if (response.data.success) {
        setRegisters(response.data.registers || []);
      }
    } catch (error) {
      toast.error('Failed to load register sessions');
    } finally {
      setLoadingRegisters(false);
    }
  };

  const fetchRegisterReport = async (registerId) => {
    setLoadingRegisterReport(true);
    try {
      const response = await axios.get(`/api/registers/report?register_id=${registerId}`);
      if (response.data.success) {
        setSelectedRegisterReport(response.data.report);
      } else {
        toast.error('Failed to load session report');
      }
    } catch (error) {
      toast.error('Failed to load session report');
    } finally {
      setLoadingRegisterReport(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'registers') {
      fetchRegistersList();
      if (!printRegisterId) {
        setSelectedRegisterReport(null);
      }
    } else if (activeTab === 'stock' && user?.role === 'admin') {
      fetchStockReport();
    }
  }, [activeTab, printRegisterId, user?.role]);

  // Daily Business Summary
  const fetchDailySummary = async () => {
    setDailyLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/daily-summary?date=${dailyDate}`);
      setDailyReport(response.data);
    } catch (error) {
      toast.error('Failed to generate daily summary');
    } finally {
      setDailyLoading(false);
    }
  };

  // Credit Report
  const fetchCreditReport = async () => {
    if (!creditStartDate || !creditEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setCreditLoading(true);
    try {
      const response = await axios.get('/api/credits');
      if (response.data.success) {
        const start = new Date(creditStartDate + 'T00:00:00');
        const end = new Date(creditEndDate + 'T23:59:59');
        const filtered = (response.data.credits || []).filter(c => {
          const created = new Date(c.created_at);
          const cleared = c.last_payment_date ? new Date(c.last_payment_date) : null;
          return (created >= start && created <= end) || (cleared && cleared >= start && cleared <= end);
        });
        setCreditReport(filtered);
      } else {
        toast.error('Failed to generate credit report');
      }
    } catch (error) {
      toast.error('Failed to generate credit report');
    } finally {
      setCreditLoading(false);
    }
  };

  // Payment Type Report
  const fetchPaymentTypeReport = async () => {
    if (!paymentStartDate || !paymentEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setPaymentLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/payment-types?start_date=${paymentStartDate}&end_date=${paymentEndDate}`);
      setPaymentReport(response.data);
    } catch (error) {
      toast.error('Failed to generate payment type report');
    } finally {
      setPaymentLoading(false);
    }
  };

  // Customer Wise Report
  const fetchCustomerWiseReport = async () => {
    if (!customerStartDate || !customerEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setCustomerLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/customer-wise?start_date=${customerStartDate}&end_date=${customerEndDate}`);
      setCustomerReport(response.data);
    } catch (error) {
      toast.error('Failed to generate customer wise report');
    } finally {
      setCustomerLoading(false);
    }
  };

  // Supplier Payment Report
  const fetchSupplierPaymentReport = async () => {
    if (!supplierStartDate || !supplierEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setSupplierLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/supplier-payments?start_date=${supplierStartDate}&end_date=${supplierEndDate}`);
      setSupplierReport(response.data);
    } catch (error) {
      toast.error('Failed to generate supplier payment report');
    } finally {
      setSupplierLoading(false);
    }
  };

  // Purchases Report
  const fetchPurchasesReport = async () => {
    if (!purchaseStartDate || !purchaseEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setPurchaseLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/purchases?start_date=${purchaseStartDate}&end_date=${purchaseEndDate}`);
      setPurchaseReport(response.data);
    } catch (error) {
      toast.error('Failed to generate purchases report');
    } finally {
      setPurchaseLoading(false);
    }
  };

  // Profit & Loss Summary
  const fetchProfitLossReport = async () => {
    if (!plStartDate || !plEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setPlLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/profit-loss?start_date=${plStartDate}&end_date=${plEndDate}`);
      if (response.data.success) {
        setPlReport(response.data);
      } else {
        toast.error(response.data.message || 'Failed to generate Profit & Loss report');
      }
    } catch (error) {
      toast.error('Failed to generate Profit & Loss report');
    } finally {
      setPlLoading(false);
    }
  };

  // Stock Report (Admin Only)
  const fetchStockReport = async (overrideStart = undefined, overrideEnd = undefined) => {
    if (user?.role !== 'admin') return;
    setStockLoading(true);
    try {
      const sDate = overrideStart !== undefined ? overrideStart : stockStartDate;
      const eDate = overrideEnd !== undefined ? overrideEnd : stockEndDate;
      const effectiveStart = sDate || eDate;
      const effectiveEnd = eDate || sDate;

      let url = '/api/analytics/reports/stock';
      if (effectiveStart && effectiveEnd) {
        url += `?start_date=${effectiveStart}&end_date=${effectiveEnd}`;
      }
      const response = await axios.get(url);
      setStockReport(response.data.stock || []);
      setStockReportMeta({
        filtered: Boolean(response.data.filtered),
        period: response.data.period || null,
        summary: response.data.summary || null
      });
    } catch (err) {
      toast.error('Failed to generate stock report');
    } finally {
      setStockLoading(false);
    }
  };

  // Commission Report
  const fetchCommissionReport = async () => {
    if (!commissionStartDate || !commissionEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setCommissionLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/commission?start_date=${commissionStartDate}&end_date=${commissionEndDate}`);
      if (response.data.success) {
        setCommissionReport(response.data);
      } else {
        toast.error('Failed to generate commission report');
      }
    } catch (error) {
      toast.error('Failed to generate commission report');
    } finally {
      setCommissionLoading(false);
    }
  };

  // Service Sales Report
  const fetchServiceSalesReport = async () => {
    if (!serviceSalesStartDate || !serviceSalesEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    setServiceSalesLoading(true);
    try {
      const response = await axios.get(`/api/analytics/reports/service-sales?start_date=${serviceSalesStartDate}&end_date=${serviceSalesEndDate}`);
      if (response.data.success) {
        setServiceSalesReport(response.data);
      } else {
        toast.error('Failed to generate service sales report');
      }
    } catch (error) {
      toast.error('Failed to generate service sales report');
    } finally {
      setServiceSalesLoading(false);
    }
  };

  // Excel Download Functions
  const downloadDailyExcel = async () => {
    try {
      const response = await axios.get(`/api/analytics/reports/daily-summary?date=${dailyDate}&format=excel`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `daily-summary-${dailyDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Excel file downloaded successfully');
    } catch (error) {
      toast.error('Failed to download Excel file');
    }
  };


  const downloadPaymentTypeExcel = async () => {
    if (!paymentStartDate || !paymentEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    try {
      const response = await axios.get(`/api/analytics/reports/payment-types?start_date=${paymentStartDate}&end_date=${paymentEndDate}&format=excel`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `payment-types-${paymentStartDate}-${paymentEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Excel file downloaded successfully');
    } catch (error) {
      toast.error('Failed to download Excel file');
    }
  };

  const downloadCustomerWiseExcel = async () => {
    if (!customerStartDate || !customerEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    try {
      const response = await axios.get(`/api/analytics/reports/customer-wise?start_date=${customerStartDate}&end_date=${customerEndDate}&format=excel`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `customer-wise-${customerStartDate}-${customerEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Excel file downloaded successfully');
    } catch (error) {
      toast.error('Failed to download Excel file');
    }
  };

  const downloadSupplierPaymentExcel = async () => {
    if (!supplierStartDate || !supplierEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    try {
      const response = await axios.get(`/api/analytics/reports/supplier-payments?start_date=${supplierStartDate}&end_date=${supplierEndDate}&format=excel`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `supplier-payments-${supplierStartDate}-${supplierEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Excel file downloaded successfully');
    } catch (error) {
      toast.error('Failed to download Excel file');
    }
  };

  const downloadPurchasesExcel = async () => {
    if (!purchaseStartDate || !purchaseEndDate) {
      toast.error('Please select both start and end dates');
      return;
    }
    try {
      const response = await axios.get(`/api/analytics/reports/purchases?start_date=${purchaseStartDate}&end_date=${purchaseEndDate}&format=excel`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `purchases-${purchaseStartDate}-${purchaseEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Excel file downloaded successfully');
    } catch (error) {
      toast.error('Failed to download Excel file');
    }
  };

  const tabs = user?.role === 'admin' ? [
    { id: 'daily', label: 'Daily Business Summary' },
    { id: 'business_summary', label: 'Business Summary Report (P&L)' },
    { id: 'stock', label: 'Stock Report' },
    { id: 'payment', label: 'Payment Type Report' },
    { id: 'customer', label: 'Customer Wise Report' },
    { id: 'supplier', label: 'Supplier Payment' },
    { id: 'purchases', label: 'Purchase of Items' },
    { id: 'credit', label: 'Credit Report' },
    { id: 'registers', label: 'Cash Register Sessions' },
    { id: 'commission', label: 'Commission Report' },
    { id: 'service_sales', label: 'Service Sales Report' },
  ] : [
    { id: 'registers', label: 'Cash Register Sessions' },
    { id: 'commission', label: 'Commission Report' },
  ];

  const handleWhatsAppShare = async () => {
    setSharing(true);
    try {
      const params = new URLSearchParams();
      params.append('tab', activeTab);
      
      if (activeTab === 'daily') {
        params.append('date', dailyDate);
      } else if (activeTab === 'business_summary') {
        if (!plStartDate || !plEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', plStartDate);
        params.append('end_date', plEndDate);
      } else if (activeTab === 'stock') {
        const effectiveStart = stockStartDate || stockEndDate;
        const effectiveEnd = stockEndDate || stockStartDate;
        if (effectiveStart && effectiveEnd) {
          params.append('start_date', effectiveStart);
          params.append('end_date', effectiveEnd);
        }
      } else if (activeTab === 'payment') {
        if (!paymentStartDate || !paymentEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', paymentStartDate);
        params.append('end_date', paymentEndDate);
      } else if (activeTab === 'customer') {
        if (!customerStartDate || !customerEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', customerStartDate);
        params.append('end_date', customerEndDate);
      } else if (activeTab === 'supplier') {
        if (!supplierStartDate || !supplierEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', supplierStartDate);
        params.append('end_date', supplierEndDate);
      } else if (activeTab === 'purchases') {
        if (!purchaseStartDate || !purchaseEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', purchaseStartDate);
        params.append('end_date', purchaseEndDate);
      } else if (activeTab === 'credit') {
        if (creditStartDate && creditEndDate) {
          params.append('start_date', creditStartDate);
          params.append('end_date', creditEndDate);
        }
      } else if (activeTab === 'registers') {
        if (!selectedRegisterReport) {
          toast.error('No active register session report opened');
          setSharing(false);
          return;
        }
        params.append('register_id', selectedRegisterReport.register_id);
      } else if (activeTab === 'commission') {
        if (!commissionStartDate || !commissionEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', commissionStartDate);
        params.append('end_date', commissionEndDate);
      } else if (activeTab === 'service_sales') {
        if (!serviceSalesStartDate || !serviceSalesEndDate) {
          toast.error('Please select both start and end dates');
          setSharing(false);
          return;
        }
        params.append('start_date', serviceSalesStartDate);
        params.append('end_date', serviceSalesEndDate);
      }

      const response = await axios.get(`/api/analytics/reports/pdf?${params.toString()}`);
      if (response.data.success && response.data.pdfUrl) {
        const backendBaseUrl = axios.defaults.baseURL || window.location.origin;
        const fullPdfUrl = `${backendBaseUrl}${response.data.pdfUrl}`;
        
        try {
          // Fetch the PDF blob to create a File object
          const fileResponse = await fetch(fullPdfUrl);
          const blob = await fileResponse.blob();
          const file = new File([blob], `report-${activeTab}-${Date.now()}.pdf`, { type: 'application/pdf' });
          
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: 'APEX Protection Car Care Report',
              text: 'Please find the attached PDF report.'
            });
            toast.success('Report PDF shared successfully!');
            return;
          }
        } catch (shareErr) {
          console.warn('Native sharing failed, falling back to link:', shareErr);
        }
        
        // Fallback to text link if navigator.share fails or is not supported
        const message = `Check out the APEX Protection Car Care report: ${fullPdfUrl}`;
        const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
        window.open(whatsappUrl, '_blank');
        toast.success('Opened PDF report link in browser.');
      } else {
        toast.error('Failed to generate report PDF');
      }
    } catch (error) {
      console.error('Error sharing PDF:', error);
      toast.error('Failed to generate and share report PDF');
    } finally {
      setSharing(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const printStyle = `
    @media print {
      @page {
        size: auto;
        margin: 6mm 6mm !important;
      }
      aside, nav, .no-print, button, input, select, header {
        display: none !important;
      }
      *, *::before, *::after {
        box-sizing: border-box !important;
      }
      body, html {
        background: white !important;
        color: black !important;
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
      }
      main, #root, .min-h-screen, div[class*="ml-"] {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
        overflow: visible !important;
      }
      .overflow-x-auto, [class*="overflow-"] {
        overflow: visible !important;
        width: 100% !important;
        max-width: 100% !important;
      }
      .print-card, .print-full-width, .bg-white, .shadow, .rounded-lg, .rounded-xl, .rounded-2xl {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        box-shadow: none !important;
        border: none !important;
      }
      h1, h2, h3, h4, p, td, th, span, div {
        color: black !important;
      }
      /* Ensure table takes exactly 100% of printable paper width and columns never crop */
      table {
        width: 100% !important;
        max-width: 100% !important;
        table-layout: fixed !important;
        border-collapse: collapse !important;
        margin-top: 8px !important;
        page-break-inside: auto !important;
      }
      tr {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      th, td {
        border: 1px solid #d1d5db !important;
        padding: 3px 4px !important;
        text-align: left !important;
        font-size: 7.5pt !important;
        line-height: 1.15 !important;
        word-break: break-word !important;
        overflow-wrap: break-word !important;
        white-space: normal !important;
      }
      th {
        background-color: #f3f4f6 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        font-weight: 700 !important;
        font-size: 7.5pt !important;
      }
    }
  `;

  const totalCreditGranted = creditReport ? creditReport.reduce((sum, c) => sum + parseFloat(c.amount || 0), 0) : 0;
  const totalOutstanding = creditReport ? creditReport.reduce((sum, c) => sum + parseFloat(c.remaining_amount || 0), 0) : 0;
  const totalRecovered = totalCreditGranted - totalOutstanding;

  return (
    <div className="space-y-6">
      <style>{printStyle}</style>
      
      {/* Screen layout content (Hidden during printing) */}
      <div className="space-y-6 no-print">
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-gray-800">Reports</h1>
          <div className="flex gap-2">
            <button
              onClick={handleWhatsAppShare}
              disabled={sharing}
              className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center gap-2 shadow-sm font-semibold disabled:opacity-50"
            >
              {sharing ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                  Generating PDF...
                </>
              ) : (
                <>💬 Share via WhatsApp</>
              )}
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition flex items-center gap-2 shadow-sm font-semibold"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Print Report
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-lg shadow no-print">
        <div className="border-b border-gray-200">
          <nav className="flex flex-wrap space-x-1 p-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-lg font-medium transition ${activeTab === tab.id
                    ? 'bg-primary-600 text-white'
                    : 'text-gray-600 hover:bg-gray-100'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Daily Business Summary */}
      {activeTab === 'daily' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Daily Business Summary</h2>
          <div className="mb-4 flex gap-4 items-end no-print">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">Date</label>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => setDailyDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <button
              onClick={fetchDailySummary}
              disabled={dailyLoading}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
            >
              {dailyLoading ? 'Loading...' : 'Generate Report'}
            </button>
            <button
              onClick={downloadDailyExcel}
              className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center gap-2"
              title="Download as Excel"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Download Excel
            </button>
          </div>

          {dailyReport && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Total Orders</p>
                  <p className="text-2xl font-bold notranslate">{dailyReport.orders?.total_orders || 0}</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Total Sales</p>
                  <p className="text-2xl font-bold text-primary-600 notranslate">
                    AED {parseFloat(dailyReport.orders?.total_sales !== undefined ? dailyReport.orders.total_sales : dailyReport.orders?.total_revenue || 0).toLocaleString()}
                  </p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Total Services</p>
                  <p className="text-2xl font-bold notranslate">{dailyReport.services?.total_services || 0}</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Services Sales</p>
                  <p className="text-2xl font-bold text-green-600 notranslate">
                    AED {parseFloat(dailyReport.services?.services_revenue || 0).toLocaleString()}
                  </p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Saloon Free Washes</p>
                  <p className="text-2xl font-bold text-indigo-600 notranslate">
                    AED {parseFloat(dailyReport.orders?.saloon_free_washes_value || 0).toLocaleString()}
                  </p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">4x4 Free Washes</p>
                  <p className="text-2xl font-bold text-purple-600 notranslate">
                    AED {parseFloat(dailyReport.orders?.four_wheel_free_washes_value || 0).toLocaleString()}
                  </p>
                </div>
              </div>

              {dailyReport.payment_methods && dailyReport.payment_methods.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-3">Payment Methods</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left">Method</th>
                          <th className="px-4 py-2 text-right">Count</th>
                          <th className="px-4 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.payment_methods.map((pm, idx) => (
                          <tr key={idx} className="border-b">
                            <td className="px-4 py-2 capitalize">{pm.method}</td>
                            <td className="px-4 py-2 text-right">{pm.count}</td>
                            <td className="px-4 py-2 text-right">
                              AED {parseFloat(pm.total_amount || 0).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Top Services & Products Sections */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Saloon Services */}
                <div>
                  <h3 className="text-lg font-semibold mb-3">Top Saloon Services</h3>
                  <div className="overflow-x-auto border border-gray-100 rounded-xl bg-white">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-bold text-gray-500 uppercase">Service</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Qty</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.top_services_saloon && dailyReport.top_services_saloon.length > 0 ? (
                          dailyReport.top_services_saloon.map((service, idx) => (
                            <tr key={idx} className="border-b hover:bg-gray-50 transition-colors">
                              <td className="px-4 py-2.5 font-medium text-gray-700">{service.name}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-gray-600 notranslate">{service.quantity_sold}</td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-primary-600 notranslate">
                                AED {parseFloat(service.revenue || 0).toFixed(2)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="3" className="px-4 py-4 text-center text-gray-400 italic">No saloon services sold</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 4x4 Services */}
                <div>
                  <h3 className="text-lg font-semibold mb-3">Top 4x4 Services</h3>
                  <div className="overflow-x-auto border border-gray-100 rounded-xl bg-white">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-bold text-gray-500 uppercase">Service</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Qty</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.top_services_4x4 && dailyReport.top_services_4x4.length > 0 ? (
                          dailyReport.top_services_4x4.map((service, idx) => (
                            <tr key={idx} className="border-b hover:bg-gray-50 transition-colors">
                              <td className="px-4 py-2.5 font-medium text-gray-700">{service.name}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-gray-600 notranslate">{service.quantity_sold}</td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-primary-600 notranslate">
                                AED {parseFloat(service.revenue || 0).toFixed(2)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="3" className="px-4 py-4 text-center text-gray-400 italic">No 4x4 services sold</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Physical Products */}
                <div>
                  <h3 className="text-lg font-semibold mb-3">Top Products</h3>
                  <div className="overflow-x-auto border border-gray-100 rounded-xl bg-white">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-bold text-gray-500 uppercase">Product</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Qty</th>
                          <th className="px-4 py-2 text-right text-xs font-bold text-gray-500 uppercase">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.top_products && dailyReport.top_products.length > 0 ? (
                          dailyReport.top_products.map((product, idx) => (
                            <tr key={idx} className="border-b hover:bg-gray-50 transition-colors">
                              <td className="px-4 py-2.5 font-medium text-gray-700">{product.name}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-gray-600 notranslate">{product.quantity_sold}</td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-primary-600 notranslate">
                                AED {parseFloat(product.revenue || 0).toFixed(2)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="3" className="px-4 py-4 text-center text-gray-400 italic">No products sold</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}


      {/* Payment Type Report */}
      {activeTab === 'payment' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Payment Type Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={paymentStartDate}
                onChange={(e) => setPaymentStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={paymentEndDate}
                onChange={(e) => setPaymentEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                onClick={fetchPaymentTypeReport}
                disabled={paymentLoading}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50 font-semibold"
              >
                {paymentLoading ? 'Loading...' : 'Generate Report'}
              </button>
              <button
                onClick={downloadPaymentTypeExcel}
                className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2 font-semibold"
                title="Download as Excel"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Download Excel
              </button>
              <button
                onClick={handlePrint}
                className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition flex items-center justify-center gap-2 font-semibold"
                title="Print Report"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                </svg>
                Print Report
              </button>
            </div>
          </div>

          {paymentReport && (
            <div className="space-y-6">
              <div className="max-w-4xl mx-auto bg-white p-6 sm:p-8 border rounded-2xl shadow-sm space-y-6 text-black print-full-width">
                {/* Header for Screen & Print with Date Range */}
                <div className="text-center space-y-1 border-b pb-6">
                  <h2 className="text-2xl font-black uppercase tracking-wide">Payment Type Report</h2>
                  <p className="text-sm font-bold text-gray-600">Business Location: Main Branch</p>
                  <p className="text-xs text-gray-500 font-mono">
                    Date Range: {paymentStartDate ? paymentStartDate.split('-').reverse().join('-') : 'All'} TO {paymentEndDate ? paymentEndDate.split('-').reverse().join('-') : (paymentStartDate ? paymentStartDate.split('-').reverse().join('-') : 'All')}
                  </p>
                </div>

                {paymentReport.payment_methods && paymentReport.payment_methods.length > 0 && (
                  <div>
                    <h3 className="text-lg font-semibold mb-3">Payment Methods Breakdown</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="px-4 py-2 text-left">Method</th>
                            <th className="px-4 py-2 text-right">Transactions</th>
                            <th className="px-4 py-2 text-right">Completed</th>
                            <th className="px-4 py-2 text-right">Pending</th>
                            <th className="px-4 py-2 text-right">Failed</th>
                            <th className="px-4 py-2 text-right">Total Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paymentReport.payment_methods.map((pm, idx) => {
                            const displayMethod = (m) => {
                              if (m === 'cash') return 'Cash';
                              if (m === 'card') return 'Card';
                              if (m === 'credit') return 'Credit';
                              if (m === 'tap') return 'TAP';
                              if (m === 'bank_transfer') return 'Bank Transfer';
                              if (m === 'saloon_free') return 'Saloon Free Wash';
                              if (m === '4x4_free') return '4x4 Free Wash';
                              if (m === 'cash_recovery') return 'Cash Recovery';
                              if (m === 'card_recovery') return 'Card Recovery';
                              if (m === 'bank_recovery') return 'Bank Recovery';
                              return m.charAt(0).toUpperCase() + m.slice(1);
                            };
                            return (
                              <tr key={idx} className="border-b">
                                <td className="px-4 py-2 font-semibold">{displayMethod(pm.method)}</td>
                                <td className="px-4 py-2 text-right">{pm.transaction_count}</td>
                                <td className="px-4 py-2 text-right">{pm.completed_count}</td>
                                <td className="px-4 py-2 text-right">{pm.pending_count}</td>
                                <td className="px-4 py-2 text-right">{pm.failed_count}</td>
                                <td className="px-4 py-2 text-right font-semibold">
                                  AED {parseFloat(pm.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-gray-100 font-bold border-t-2 border-gray-300">
                          <tr>
                            <td className="px-4 py-2.5 text-left">Total</td>
                            <td className="px-4 py-2.5 text-right">
                              {paymentReport.payment_methods.reduce((s, pm) => s + (parseInt(pm.transaction_count) || 0), 0)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {paymentReport.payment_methods.reduce((s, pm) => s + (parseInt(pm.completed_count) || 0), 0)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {paymentReport.payment_methods.reduce((s, pm) => s + (parseInt(pm.pending_count) || 0), 0)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {paymentReport.payment_methods.reduce((s, pm) => s + (parseInt(pm.failed_count) || 0), 0)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-black text-indigo-700">
                              AED {paymentReport.payment_methods.reduce((s, pm) => s + (parseFloat(pm.total_amount) || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Customer Wise Report */}
      {activeTab === 'customer' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Customer Wise Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={customerStartDate}
                onChange={(e) => setCustomerStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={customerEndDate}
                onChange={(e) => setCustomerEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                onClick={fetchCustomerWiseReport}
                disabled={customerLoading}
                className="flex-1 px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
              >
                {customerLoading ? 'Loading...' : 'Generate Report'}
              </button>
              <button
                onClick={downloadCustomerWiseExcel}
                className="flex-1 px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2"
                title="Download as Excel"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Download Excel
              </button>
            </div>
          </div>

          {customerReport && customerReport.customers && customerReport.customers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 text-left">Customer</th>
                    <th className="px-4 py-2 text-left">Phone</th>
                    <th className="px-4 py-2 text-left">Vehicle</th>
                    <th className="px-4 py-2 text-right">Orders</th>
                    <th className="px-4 py-2 text-right">Services</th>
                    <th className="px-4 py-2 text-right">Total Spent</th>
                    <th className="px-4 py-2 text-right">Services Spent</th>
                    <th className="px-4 py-2 text-right">Paid</th>
                    <th className="px-4 py-2 text-right">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {customerReport.customers.map((customer) => (
                    <tr key={customer.id} className="border-b hover:bg-gray-50">
                      <td className="px-4 py-2">{customer.name}</td>
                      <td className="px-4 py-2">{customer.phone || 'N/A'}</td>
                      <td className="px-4 py-2">{customer.vehicle_plate}</td>
                      <td className="px-4 py-2 text-right">{customer.total_orders}</td>
                      <td className="px-4 py-2 text-right">{customer.total_services}</td>
                      <td className="px-4 py-2 text-right font-semibold">
                        AED {parseFloat(customer.total_spent || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right">
                        AED {parseFloat(customer.services_spent || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-green-600">
                        AED {parseFloat(customer.paid_amount || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-right text-orange-600">
                        AED {parseFloat(customer.pending_amount || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Supplier Payment Report */}
      {activeTab === 'supplier' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Supplier Payment Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={supplierStartDate}
                onChange={(e) => setSupplierStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={supplierEndDate}
                onChange={(e) => setSupplierEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                onClick={fetchSupplierPaymentReport}
                disabled={supplierLoading}
                className="flex-1 px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
              >
                {supplierLoading ? 'Loading...' : 'Generate Report'}
              </button>
              <button
                onClick={downloadSupplierPaymentExcel}
                className="flex-1 px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2"
                title="Download as Excel"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Download Excel
              </button>
            </div>
          </div>

          {supplierReport && supplierReport.suppliers && supplierReport.suppliers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 text-left">Supplier</th>
                    <th className="px-4 py-2 text-left">Contact</th>
                    <th className="px-4 py-2 text-left">Phone</th>
                    <th className="px-4 py-2 text-right">Products</th>
                    <th className="px-4 py-2 text-right">Orders</th>
                    <th className="px-4 py-2 text-right">Items Sold</th>
                    <th className="px-4 py-2 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierReport.suppliers.map((supplier) => (
                    <tr key={supplier.supplier_id} className="border-b hover:bg-gray-50">
                      <td className="px-4 py-2 font-semibold">{supplier.supplier_name}</td>
                      <td className="px-4 py-2">{supplier.contact_person || 'N/A'}</td>
                      <td className="px-4 py-2">{supplier.phone || 'N/A'}</td>
                      <td className="px-4 py-2 text-right">{supplier.products_count}</td>
                      <td className="px-4 py-2 text-right">{supplier.orders_involved}</td>
                      <td className="px-4 py-2 text-right">{supplier.items_sold || 0}</td>
                      <td className="px-4 py-2 text-right font-semibold text-primary-600">
                        AED {parseFloat(supplier.total_revenue_from_products || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Purchase of Items Report */}
      {activeTab === 'purchases' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Purchase of Items Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={purchaseStartDate}
                onChange={(e) => setPurchaseStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={purchaseEndDate}
                onChange={(e) => setPurchaseEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                onClick={fetchPurchasesReport}
                disabled={purchaseLoading}
                className="flex-1 px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
              >
                {purchaseLoading ? 'Loading...' : 'Generate Report'}
              </button>
              <button
                onClick={downloadPurchasesExcel}
                className="flex-1 px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition flex items-center justify-center gap-2"
                title="Download as Excel"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Download Excel
              </button>
            </div>
          </div>

          {purchaseReport && (
            <div className="space-y-6">
              {purchaseReport.category_summary && purchaseReport.category_summary.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-3">Category Summary</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {purchaseReport.category_summary.map((cat, idx) => (
                      <div key={idx} className="bg-gray-50 p-4 rounded-lg">
                        <p className="text-sm text-gray-600">{cat.category}</p>
                        <p className="text-xl font-bold">{cat.product_count} Products</p>
                        <p className="text-lg text-primary-600">
                          AED {parseFloat(cat.category_revenue || 0).toLocaleString()}
                        </p>
                        <p className="text-sm text-gray-500">{cat.total_quantity_sold} items sold</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {purchaseReport.items && purchaseReport.items.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-3">Items Purchased</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left">Product</th>
                          <th className="px-4 py-2 text-left">Category</th>
                          <th className="px-4 py-2 text-left">Supplier</th>
                          <th className="px-4 py-2 text-right">Quantity</th>
                          <th className="px-4 py-2 text-right">Orders</th>
                          <th className="px-4 py-2 text-right">Avg Price</th>
                          <th className="px-4 py-2 text-right">Total Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {purchaseReport.items.map((item) => (
                          <tr key={item.id} className="border-b hover:bg-gray-50">
                            <td className="px-4 py-2 font-semibold">{item.name}</td>
                            <td className="px-4 py-2">{item.category}</td>
                            <td className="px-4 py-2">{item.supplier_name || 'N/A'}</td>
                            <td className="px-4 py-2 text-right">{item.quantity_sold}</td>
                            <td className="px-4 py-2 text-right">{item.order_count}</td>
                            <td className="px-4 py-2 text-right">
                              AED {parseFloat(item.average_price || 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-primary-600">
                              AED {parseFloat(item.total_revenue || 0).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Business Summary Report */}
      {activeTab === 'business_summary' && (
        <div className="bg-white p-6 rounded-lg shadow space-y-6">
          <h2 className="text-xl font-bold mb-4">Business Summary Report</h2>
          <div className="mb-4 flex flex-col sm:flex-row gap-4 items-end bg-gray-50 p-4 rounded-xl border no-print">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={plStartDate}
                onChange={(e) => setPlStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={plEndDate}
                onChange={(e) => setPlEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <button
              onClick={fetchProfitLossReport}
              disabled={plLoading}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50 font-bold"
            >
              {plLoading ? 'Generating...' : 'Generate P&L'}
            </button>
            {plReport && plReport.summary && (
              <button
                type="button"
                onClick={() => window.print()}
                className="px-6 py-2 bg-gray-800 text-white rounded-lg hover:bg-black transition font-bold flex items-center gap-2"
              >
                🖨️ Print Report
              </button>
            )}
          </div>

          {plReport && plReport.summary && (
            <div className="space-y-6">
              {/* Restructured Business Summary Printable Template Sheet */}
              <div className="max-w-3xl mx-auto bg-white p-8 border rounded-2xl shadow-sm space-y-6 text-black print-full-width">
                {/* Header */}
                <div className="text-center space-y-1 border-b pb-6">
                  <h2 className="text-2xl font-black uppercase tracking-wide">Business Summary Report</h2>
                  <p className="text-sm font-bold text-gray-600">Business Location: Main Branch</p>
                  <p className="text-xs text-gray-500 font-mono">
                    Date Range: {plStartDate ? plStartDate.split('-').reverse().join('-') : ''} TO {plEndDate ? plEndDate.split('-').reverse().join('-') : ''}
                  </p>
                </div>

                {/* Report Body */}
                <div className="space-y-6 text-sm">
                  
                  {/* Sales Details Section */}
                  <div className="space-y-2">
                    <h3 className="font-extrabold text-base border-b pb-1 text-gray-900 uppercase">Sales Details :</h3>
                    <div className="space-y-1.5 pl-2">
                      <div className="flex justify-between">
                        <span className="text-gray-700">Total Sales</span>
                        <span className="font-mono text-gray-900 font-bold">{parseFloat(plReport.summary.total_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-700">Sales Return</span>
                        <span className="font-mono text-gray-900">0.000</span>
                      </div>
                      <div className="flex justify-between font-bold border-t border-b py-1 my-1">
                        <span className="text-gray-900">Net Sales</span>
                        <span className="font-mono text-indigo-700 font-extrabold">{parseFloat(plReport.summary.net_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between pl-4">
                        <span className="text-gray-500">Cash Sale</span>
                        <span className="font-mono text-gray-800 font-semibold">{parseFloat(plReport.summary.cash_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between pl-4">
                        <span className="text-gray-500">Card Sale</span>
                        <span className="font-mono text-gray-800 font-semibold">{parseFloat(plReport.summary.card_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between pl-4">
                        <span className="text-gray-500">TAP Sale</span>
                        <span className="font-mono text-gray-800 font-semibold">{parseFloat(plReport.summary.tap_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between pl-4">
                        <span className="text-gray-500">Credit Sale</span>
                        <span className="font-mono text-gray-800 font-semibold">{parseFloat(plReport.summary.credit_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between pl-4">
                        <span className="text-gray-500">Bank Transfer Sales</span>
                        <span className="font-mono text-gray-800 font-semibold">{parseFloat(plReport.summary.bank_transfer_sales || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between font-bold border-t pt-1.5 mt-2">
                        <span className="text-gray-700">Cost of Goods / Services</span>
                        <span className="font-mono text-red-600 font-bold">{parseFloat(plReport.summary.total_cost || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between font-extrabold border-t pt-1.5 mt-2">
                        <span className="text-gray-900">Total Profit</span>
                        <span className={`font-mono text-base ${plReport.summary.net_profit >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {parseFloat(plReport.summary.net_profit || 0).toFixed(3)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold border-t border-dashed pt-2 mt-2 notranslate" translate="no">
                        <span className="text-gray-800">Total Cash Sales + Cash Recover =</span>
                        <span className="font-mono text-gray-900 font-extrabold">
                          {(parseFloat(plReport.summary.cash_sales || 0) + parseFloat(plReport.summary.cash_recovery || 0)).toFixed(3)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold py-1 notranslate" translate="no">
                        <span className="text-gray-800">Total Card Sales + Card Recover =</span>
                        <span className="font-mono text-gray-900 font-extrabold">
                          {(parseFloat(plReport.summary.card_sales || 0) + parseFloat(plReport.summary.card_recovery || 0)).toFixed(3)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Credit Recovery Section */}
                  <div className="space-y-2 pt-2">
                    <h3 className="font-extrabold text-base border-b pb-1 text-gray-900 uppercase">Credit Recovery :</h3>
                    <div className="space-y-1.5 pl-2">
                      <div className="flex justify-between">
                        <span className="text-gray-700">Cash Recovery</span>
                        <span className="font-mono text-gray-900 font-semibold">{parseFloat(plReport.summary.cash_recovery || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-700">Card Recovery</span>
                        <span className="font-mono text-gray-900 font-semibold">{parseFloat(plReport.summary.card_recovery || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-700">Bank Transfer</span>
                        <span className="font-mono text-gray-900 font-semibold">{parseFloat(plReport.summary.bank_recovery || 0).toFixed(3)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Purchase Details Section */}
                  <div className="space-y-2 pt-2">
                    <h3 className="font-extrabold text-base border-b pb-1 text-gray-900 uppercase">Purchase Details:</h3>
                    <div className="space-y-1.5 pl-2">
                      <div className="flex justify-between">
                        <span className="text-gray-700">Total Purchase</span>
                        <span className="font-mono text-gray-900 font-bold">{parseFloat(plReport.summary.total_purchases || 0).toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-700">Purchase Return</span>
                        <span className="font-mono text-gray-900">0.000</span>
                      </div>
                    </div>
                  </div>

                  {/* Expense Details Section */}
                  <div className="space-y-2 pt-2">
                    <h3 className="font-extrabold text-base border-b pb-1 text-gray-900 uppercase">Expense Details:</h3>
                    <div className="space-y-1.5 pl-2">
                      <div className="flex justify-between">
                        <span className="text-gray-700">Total Expense</span>
                        <span className="font-mono text-gray-900 font-bold">{parseFloat(plReport.summary.total_expenses || 0).toFixed(3)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Other Activities Section */}
                  <div className="space-y-2 pt-2">
                    <h3 className="font-extrabold text-base border-b pb-1 text-gray-900 uppercase">Other Activities:</h3>
                    <div className="space-y-1.5 pl-2">
                      <div className="flex justify-between">
                        <span className="text-gray-700">Saloon Free Wash</span>
                        <span className="font-mono text-gray-900 font-bold">{parseFloat(plReport.summary.saloon_free_wash_total || 0).toFixed(3)} ({plReport.summary.saloon_free_wash_count || 0} washes)</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-700">4*4 Free Wash</span>
                        <span className="font-mono text-gray-900 font-bold">{parseFloat(plReport.summary.fourx4_free_wash_total || 0).toFixed(3)} ({plReport.summary.fourx4_free_wash_count || 0} washes)</span>
                      </div>
                    </div>
                  </div>

                </div>

                {/* Print Footer */}
                <div className="hidden print:block pt-12 text-center text-[10px] text-gray-400 border-t border-dashed">
                  Thank you for choosing APEX Protection Car Care POS System.
                </div>
              </div>

              {/* Categorized breakdowns displayed on screen only */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 no-print border-t">
                {/* Purchases by Category */}
                <div className="space-y-3">
                  <h3 className="text-sm font-extrabold text-gray-800 border-b pb-2 uppercase tracking-wide">📦 Purchases by Category</h3>
                  {plReport.purchases_by_category && plReport.purchases_by_category.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500">Category</th>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500 text-center">Count</th>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500 text-right">Total Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y text-xs">
                          {plReport.purchases_by_category.map((cat, idx) => (
                            <tr key={idx} className="hover:bg-gray-50/50">
                              <td className="px-4 py-2 font-semibold text-gray-700 capitalize">{cat.category}</td>
                              <td className="px-4 py-2 text-center font-mono text-gray-600">{cat.count}</td>
                              <td className="px-4 py-2 font-bold text-right text-gray-900">
                                AED {parseFloat(cat.total).toFixed(3)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="text-center py-6 bg-gray-50 rounded-xl text-gray-400 text-xs">
                      No purchases recorded in this range.
                    </div>
                  )}
                </div>

                {/* Expenses by Category */}
                <div className="space-y-3">
                  <h3 className="text-sm font-extrabold text-gray-800 border-b pb-2 uppercase tracking-wide">💸 Expenses by Category</h3>
                  {plReport.expenses_by_category && plReport.expenses_by_category.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500">Category</th>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500 text-center">Count</th>
                            <th className="px-4 py-2 text-[10px] font-bold uppercase text-gray-500 text-right">Total Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y text-xs">
                          {plReport.expenses_by_category.map((cat, idx) => (
                            <tr key={idx} className="hover:bg-gray-50/50">
                              <td className="px-4 py-2 font-semibold text-gray-700 capitalize">{cat.category}</td>
                              <td className="px-4 py-2 text-center font-mono text-gray-600">{cat.count}</td>
                              <td className="px-4 py-2 font-bold text-right text-gray-900">
                                AED {parseFloat(cat.total).toFixed(3)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="text-center py-6 bg-gray-50 rounded-xl text-gray-400 text-xs">
                      No expenses recorded in this range.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Commission Report */}
      {activeTab === 'commission' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Commission Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={commissionStartDate}
                onChange={(e) => setCommissionStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={commissionEndDate}
                onChange={(e) => setCommissionEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={fetchCommissionReport}
                disabled={commissionLoading}
                className="w-full px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
              >
                {commissionLoading ? 'Loading...' : 'Generate Report'}
              </button>
            </div>
          </div>

          {commissionReport && (
            <div className="space-y-6 print-full-width">
              {/* Report Header */}
              <div className="text-center border-b pb-4 mb-4">
                <h1 className="text-2xl font-black uppercase tracking-wide">APEX PROTECTION CAR CARE</h1>
                <p className="text-sm font-semibold text-gray-500">Business Location: Kalba Sharjah</p>
                <h2 className="text-xl font-bold mt-2">Commission Report</h2>
                <p className="text-sm text-gray-600">
                  Period: {commissionStartDate} to {commissionEndDate}
                </p>
              </div>
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b">
                      <th className="px-4 py-3 text-left font-bold">Service Name</th>
                      <th className="px-4 py-3 text-right font-bold">Quantity</th>
                      <th className="px-4 py-3 text-right font-bold">Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Saloon Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={3}>Saloon</td>
                    </tr>
                    {commissionReport.saloon && commissionReport.saloon.length > 0 ? (
                      commissionReport.saloon.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.service_name}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.commission).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={3}>No Saloon services found</td>
                      </tr>
                    )}
                    {/* Saloon Total Row */}
                    {commissionReport.saloon && commissionReport.saloon.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.saloon.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.saloon.reduce((s, r) => s + parseFloat(r.commission), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}

                    {/* Spacer */}
                    <tr className="border-b">
                      <td colSpan={3} className="py-1"></td>
                    </tr>

                    {/* 4x4 Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={3}>4x4</td>
                    </tr>
                    {commissionReport.fourx4 && commissionReport.fourx4.length > 0 ? (
                      commissionReport.fourx4.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.service_name}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.commission).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={3}>No 4x4 services found</td>
                      </tr>
                    )}
                    {/* 4x4 Total Row */}
                    {commissionReport.fourx4 && commissionReport.fourx4.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.fourx4.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.fourx4.reduce((s, r) => s + parseFloat(r.commission), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}

                    {/* Spacer */}
                    <tr className="border-b">
                      <td colSpan={3} className="py-1"></td>
                    </tr>

                    {/* VIP Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={3}>VIP</td>
                    </tr>
                    {commissionReport.vip && commissionReport.vip.length > 0 ? (
                      commissionReport.vip.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.vehicle_type}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.commission).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={3}>No VIP services found</td>
                      </tr>
                    )}
                    {/* VIP Total Row */}
                    {commissionReport.vip && commissionReport.vip.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.vip.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {commissionReport.vip.reduce((s, r) => s + parseFloat(r.commission), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Service Sales Report */}
      {activeTab === 'service_sales' && (
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-bold mb-4">Service Sales Report</h2>
          <div className="mb-4 grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={serviceSalesStartDate}
                onChange={(e) => setServiceSalesStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={serviceSalesEndDate}
                onChange={(e) => setServiceSalesEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={fetchServiceSalesReport}
                disabled={serviceSalesLoading}
                className="w-full px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
              >
                {serviceSalesLoading ? 'Loading...' : 'Generate Report'}
              </button>
            </div>
          </div>

          {serviceSalesReport && (
            <div className="space-y-6 print-full-width">
              {/* Report Header */}
              <div className="text-center border-b pb-4 mb-4">
                <h1 className="text-2xl font-black uppercase tracking-wide">APEX PROTECTION CAR CARE</h1>
                <p className="text-sm font-semibold text-gray-500">Business Location: Kalba Sharjah</p>
                <h2 className="text-xl font-bold mt-2">Service Wise Report</h2>
                <p className="text-sm text-gray-600">
                  Period: {serviceSalesStartDate} to {serviceSalesEndDate}
                </p>
              </div>
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b">
                      <th className="px-4 py-3 text-left font-bold">Service Name</th>
                      <th className="px-4 py-3 text-right font-bold">Quantity</th>
                      <th className="px-4 py-3 text-right font-bold">Selling Price (AED)</th>
                      <th className="px-4 py-3 text-right font-bold">Net Price (AED)</th>
                      <th className="px-4 py-3 text-right font-bold">Cost Price (AED)</th>
                      <th className="px-4 py-3 text-right font-bold">Profit (AED)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Saloon Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={6}>Saloon</td>
                    </tr>
                    {serviceSalesReport.saloon && serviceSalesReport.saloon.length > 0 ? (
                      serviceSalesReport.saloon.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.service_name}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.selling_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.net_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.cost_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.profit).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={6}>No Saloon services found</td>
                      </tr>
                    )}
                    {/* Saloon Total Row */}
                    {serviceSalesReport.saloon && serviceSalesReport.saloon.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.saloon.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.saloon.reduce((s, r) => s + parseFloat(r.selling_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.saloon.reduce((s, r) => s + parseFloat(r.net_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.saloon.reduce((s, r) => s + parseFloat(r.cost_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.saloon.reduce((s, r) => s + parseFloat(r.profit), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}

                    {/* Spacer */}
                    <tr className="border-b">
                      <td colSpan={6} className="py-1"></td>
                    </tr>

                    {/* 4x4 Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={6}>4x4</td>
                    </tr>
                    {serviceSalesReport.fourx4 && serviceSalesReport.fourx4.length > 0 ? (
                      serviceSalesReport.fourx4.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.service_name}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.selling_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.net_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.cost_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.profit).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={6}>No 4x4 services found</td>
                      </tr>
                    )}
                    {/* 4x4 Total Row */}
                    {serviceSalesReport.fourx4 && serviceSalesReport.fourx4.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.fourx4.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.fourx4.reduce((s, r) => s + parseFloat(r.selling_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.fourx4.reduce((s, r) => s + parseFloat(r.net_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.fourx4.reduce((s, r) => s + parseFloat(r.cost_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.fourx4.reduce((s, r) => s + parseFloat(r.profit), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}

                    {/* Spacer */}
                    <tr className="border-b">
                      <td colSpan={6} className="py-1"></td>
                    </tr>

                    {/* VIP Section */}
                    <tr className="border-b bg-gray-50">
                      <td className="px-4 py-2 font-bold" colSpan={6}>VIP</td>
                    </tr>
                    {serviceSalesReport.vip && serviceSalesReport.vip.length > 0 ? (
                      serviceSalesReport.vip.map((row, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2">{row.service_name}</td>
                          <td className="px-4 py-2 text-right">{row.quantity}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.selling_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.net_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.cost_price).toFixed(2)}</td>
                          <td className="px-4 py-2 text-right">{parseFloat(row.profit).toFixed(2)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b">
                        <td className="px-4 py-2 text-gray-400 italic" colSpan={6}>No VIP services found</td>
                      </tr>
                    )}
                    {/* VIP Total Row */}
                    {serviceSalesReport.vip && serviceSalesReport.vip.length > 0 && (
                      <tr className="border-b" style={{ backgroundColor: '#FFFF00' }}>
                        <td className="px-4 py-2 font-bold">Total</td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.vip.reduce((s, r) => s + parseInt(r.quantity), 0)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.vip.reduce((s, r) => s + parseFloat(r.selling_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.vip.reduce((s, r) => s + parseFloat(r.net_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.vip.reduce((s, r) => s + parseFloat(r.cost_price), 0).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right font-bold">
                          {serviceSalesReport.vip.reduce((s, r) => s + parseFloat(r.profit), 0).toFixed(2)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stock Report (Admin Only) */}
      {activeTab === 'stock' && user?.role === 'admin' && (
        <div className="bg-white p-6 rounded-lg shadow space-y-6">
          <div className="flex justify-between items-center border-b pb-4 no-print">
            <h2 className="text-xl font-bold text-gray-800">Stock Inventory Report</h2>
            <div className="flex gap-2">
              <button
                onClick={handleWhatsAppShare}
                disabled={sharing}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-bold transition flex items-center gap-2 text-xs disabled:opacity-50"
              >
                {sharing ? (
                  <>
                    <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white"></div>
                    Generating...
                  </>
                ) : (
                  <>💬 Share via WhatsApp</>
                )}
              </button>
              <button
                onClick={handlePrint}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 font-bold transition flex items-center gap-2 text-xs"
              >
                🖨️ Print Stock Report
              </button>
            </div>
          </div>

          <div className="mb-4 flex flex-col sm:flex-row gap-4 items-end bg-gray-50 p-4 rounded-xl border no-print">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={stockStartDate}
                onChange={(e) => setStockStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg bg-white"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={stockEndDate}
                onChange={(e) => setStockEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg bg-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => fetchStockReport()}
                disabled={stockLoading}
                className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50 font-bold"
              >
                {stockLoading ? 'Generating...' : 'Generate Report'}
              </button>
              {(stockStartDate || stockEndDate || stockReportMeta.filtered) && (
                <button
                  type="button"
                  onClick={() => {
                    setStockStartDate('');
                    setStockEndDate('');
                    fetchStockReport('', '');
                  }}
                  disabled={stockLoading}
                  className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition font-semibold text-sm"
                >
                  Clear (All Time)
                </button>
              )}
            </div>
          </div>

          {stockReport && (() => {
            const totalStockUnits = stockReport.reduce((sum, item) => sum + parseInt(item.current_stock || 0, 10), 0);
            const outOfStockCount = stockReport.filter(item => parseInt(item.current_stock || 0, 10) === 0).length;
            const lowStockCount = stockReport.filter(item => parseInt(item.current_stock || 0, 10) <= 5 && parseInt(item.current_stock || 0, 10) > 0).length;
            const totalUnitsSold = stockReport.reduce((sum, item) => sum + parseInt(item.quantity_sold || 0, 10), 0);
            const totalUnitsPurchased = stockReport.reduce((sum, item) => sum + parseInt(item.quantity_purchased || 0, 10), 0);
            const totalStockCostValue = stockReport.reduce((sum, item) => sum + parseFloat(item.stock_cost_value ?? (parseInt(item.current_stock || 0, 10) * parseFloat(item.cost_price || 0))), 0);
            const totalStockSellingValue = stockReport.reduce((sum, item) => sum + parseFloat(item.stock_selling_value ?? (parseInt(item.current_stock || 0, 10) * parseFloat(item.selling_price || 0))), 0);
            const totalSalesRevenue = stockReport.reduce((sum, item) => sum + parseFloat(item.sales_revenue || 0), 0);
            const totalSalesProfit = stockReport.reduce((sum, item) => sum + parseFloat(item.sales_profit ?? (parseFloat(item.sales_revenue || 0) - (parseInt(item.quantity_sold || 0, 10) * parseFloat(item.cost_price || 0)))), 0);
            const periodLabel = stockReportMeta.filtered && stockReportMeta.period
              ? (stockReportMeta.period.start_date === stockReportMeta.period.end_date
                ? stockReportMeta.period.start_date
                : `${stockReportMeta.period.start_date} to ${stockReportMeta.period.end_date}`)
              : 'All Time (Current Live Inventory)';

            return (
              <div className="space-y-6 print-full-width">
                {/* Report Header for printing */}
                <div className="hidden print:block text-center border-b pb-4">
                  <h1 className="text-2xl font-black uppercase tracking-wide">APEX PROTECTION CAR CARE</h1>
                  <h2 className="text-base font-bold text-gray-650">Stock Inventory & Sales Report</h2>
                  <p className="text-xs text-gray-450 mt-1">Period: {periodLabel}</p>
                  <p className="text-xs text-gray-450">Generated At: {new Date().toLocaleString()}</p>
                </div>

                {/* Active filter info badge */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600 bg-slate-50 px-4 py-2.5 rounded-lg border no-print">
                  <span>
                    Showing <strong>{stockReport.length}</strong> real product(s) · Period: <strong>{periodLabel}</strong>
                  </span>
                  {stockReportMeta.filtered && (
                    <span className="text-primary-700 font-semibold">
                      Filtered: displaying only items with sales, purchases, or additions in this date range
                    </span>
                  )}
                </div>

                {/* Quantity Summary Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-blue-50/50 border border-blue-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Total Stock Units</span>
                    <p className="text-2xl font-black text-blue-700 mt-1">{totalStockUnits}</p>
                  </div>
                  <div className="bg-red-50/50 border border-red-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Out of Stock Items</span>
                    <p className="text-2xl font-black text-red-700 mt-1">{outOfStockCount}</p>
                  </div>
                  <div className="bg-amber-50/50 border border-amber-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Low Stock Items (≤5)</span>
                    <p className="text-2xl font-black text-amber-700 mt-1">{lowStockCount}</p>
                  </div>
                  <div className="bg-green-50/50 border border-green-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Total Units Sold</span>
                    <p className="text-2xl font-black text-green-700 mt-1">{totalUnitsSold}</p>
                  </div>
                </div>

                {/* Financial Stock Value Summary Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Stock Value (Cost)</span>
                    <p className="text-xl font-black text-slate-800 mt-1">
                      AED {totalStockCostValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="bg-indigo-50/60 border border-indigo-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Stock Value (Selling)</span>
                    <p className="text-xl font-black text-indigo-700 mt-1">
                      AED {totalStockSellingValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="bg-emerald-50/60 border border-emerald-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Sales Revenue</span>
                    <p className="text-xl font-black text-emerald-700 mt-1">
                      AED {totalSalesRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="bg-teal-50/60 border border-teal-100 p-4 rounded-xl text-center">
                    <span className="text-xs text-gray-500 uppercase font-black">Sales Profit</span>
                    <p className={`text-xl font-black mt-1 ${totalSalesProfit >= 0 ? 'text-teal-700' : 'text-red-600'}`}>
                      AED {totalSalesProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>

                {/* Table of Details */}
                <div className="overflow-x-auto border rounded-xl shadow-sm bg-white">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-100 border-b font-bold text-gray-700">
                        <th className="p-3">ID</th>
                        <th className="p-3">Product Name</th>
                        <th className="p-3">Category</th>
                        <th className="p-3 text-right">Cost Price (AED)</th>
                        <th className="p-3 text-right">Selling Price (AED)</th>
                        {stockReportMeta.filtered && (
                          <th className="p-3 text-right">Opening</th>
                        )}
                        <th className="p-3 text-right">Stock In</th>
                        <th className="p-3 text-right">Qty Sold</th>
                        <th className="p-3 text-right">Qty Remaining</th>
                        <th className="p-3 text-right">Stock Value (Cost)</th>
                        <th className="p-3 text-right">Sales Total (AED)</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-right">Shortage Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {stockReport.length > 0 ? (
                        stockReport.map((item) => {
                          const remStock = parseInt(item.current_stock || 0, 10);
                          const costVal = parseFloat(item.stock_cost_value ?? (remStock * parseFloat(item.cost_price || 0)));
                          const salesVal = parseFloat(item.sales_revenue || 0);
                          return (
                            <tr key={item.id} className="hover:bg-gray-50/50 transition-colors">
                              <td className="p-3 font-mono text-gray-500">#{item.id}</td>
                              <td className="p-3 font-bold text-gray-800">{item.name}</td>
                              <td className="p-3">
                                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full bg-slate-100 text-slate-700">
                                  {item.category}
                                </span>
                              </td>
                              <td className="p-3 text-right font-mono text-gray-650">
                                {parseFloat(item.cost_price || 0).toFixed(2)}
                              </td>
                              <td className="p-3 text-right font-mono text-gray-900 font-semibold">
                                {parseFloat(item.selling_price || 0).toFixed(2)}
                              </td>
                              {stockReportMeta.filtered && (
                                <td className="p-3 text-right font-mono text-gray-600">
                                  {item.opening_stock ?? 0}
                                </td>
                              )}
                              <td className="p-3 text-right font-semibold text-blue-600">
                                {item.quantity_purchased || 0}
                              </td>
                              <td className="p-3 text-right font-semibold text-green-600">
                                {item.quantity_sold || 0}
                              </td>
                              <td className={`p-3 text-right font-extrabold ${remStock === 0 ? 'text-red-600' : 'text-gray-900'}`}>
                                {remStock}
                              </td>
                              <td className="p-3 text-right font-mono text-slate-700 font-semibold">
                                {costVal.toFixed(2)}
                              </td>
                              <td className="p-3 text-right font-mono text-emerald-700 font-semibold">
                                {salesVal.toFixed(2)}
                              </td>
                              <td className="p-3 text-center">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                                  item.stock_status === 'Out of Stock' ? 'bg-red-100 text-red-800' :
                                  item.stock_status === 'Low Stock' ? 'bg-amber-100 text-amber-800' :
                                  'bg-green-100 text-green-800'
                                }`}>
                                  {item.stock_status}
                                </span>
                              </td>
                              <td className="p-3 text-right font-bold text-red-650">
                                {item.quantity_short > 0 ? `${item.quantity_short} units` : '-'}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={stockReportMeta.filtered ? 13 : 12} className="p-6 text-center text-gray-400">
                            {stockReportMeta.filtered
                              ? 'No stock activity (sales, purchases, or new items) found for the selected date range.'
                              : 'No active stock products registered in the database.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {stockReport.length > 0 && (
                      <tfoot className="bg-gray-100 border-t-2 border-gray-300 font-extrabold text-gray-900">
                        <tr>
                          <td colSpan={stockReportMeta.filtered ? 6 : 5} className="p-3 text-right uppercase tracking-wider">
                            Totals ({stockReport.length} products)
                          </td>
                          <td className="p-3 text-right text-blue-700">{totalUnitsPurchased}</td>
                          <td className="p-3 text-right text-green-700">{totalUnitsSold}</td>
                          <td className="p-3 text-right">{totalStockUnits}</td>
                          <td className="p-3 text-right font-mono">AED {totalStockCostValue.toFixed(2)}</td>
                          <td className="p-3 text-right font-mono text-emerald-700">AED {totalSalesRevenue.toFixed(2)}</td>
                          <td colSpan="2" className="p-3"></td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Credit Report */}
      {activeTab === 'credit' && (
        <div className="bg-white p-6 rounded-lg shadow space-y-6">
          <h2 className="text-xl font-bold mb-4">Credit Report</h2>
          <div className="mb-4 flex flex-col sm:flex-row gap-4 items-end bg-gray-50 p-4 rounded-xl border no-print">
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={creditStartDate}
                onChange={(e) => setCreditStartDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={creditEndDate}
                onChange={(e) => setCreditEndDate(e.target.value)}
                className="w-full px-4 py-2 border rounded-lg"
              />
            </div>
            <button
              onClick={fetchCreditReport}
              disabled={creditLoading}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50 font-bold"
            >
              {creditLoading ? 'Generating...' : 'Generate Report'}
            </button>
            <button
              onClick={handlePrint}
              className="px-6 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition flex items-center justify-center gap-2 font-bold"
              title="Print Credit Report"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Print Report
            </button>
          </div>

          {creditReport && (
            <div className="space-y-6">
              {/* Header for Print */}
              <div className="text-center space-y-1 border-b pb-4 mb-4 hidden print:block">
                <h2 className="text-xl font-bold uppercase tracking-wide">Customer Credit Report</h2>
                <p className="text-xs font-semibold text-gray-600">Business Location: Main Branch</p>
                <p className="text-xs text-gray-500 font-mono">
                  Date Range: {creditStartDate ? creditStartDate.split('-').reverse().join('-') : 'All'} TO {creditEndDate ? creditEndDate.split('-').reverse().join('-') : (creditStartDate ? creditStartDate.split('-').reverse().join('-') : 'All')}
                </p>
              </div>

              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                  <span className="text-sm font-bold text-gray-500 uppercase tracking-wider">Total Credit Granted</span>
                  <h3 className="text-3xl font-black text-orange-600 mt-2">
                    AED {totalCreditGranted.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </h3>
                </div>
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                  <span className="text-sm font-bold text-gray-500 uppercase tracking-wider">Total Recovered</span>
                  <h3 className="text-3xl font-black text-green-600 mt-2">
                    AED {totalRecovered.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </h3>
                </div>
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between">
                  <span className="text-sm font-bold text-gray-500 uppercase tracking-wider">Total Outstanding Balance</span>
                  <h3 className="text-3xl font-black text-red-600 mt-2">
                    AED {totalOutstanding.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </h3>
                </div>
              </div>

              {/* Credits List Table */}
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left print:table-fixed">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 w-[11%]">Date Granted</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 w-[11%]">Cleared Date</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 w-[18%]">Customer</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 w-[15%]">Plate</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 text-right w-[11%]">Total Credit</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 text-right w-[11%]">Recovered</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 text-right w-[11%]">Remaining</th>
                      <th className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-gray-500 text-center w-[12%]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {creditReport.length > 0 ? (
                      creditReport.map((c) => (
                        <tr key={c.id} className="hover:bg-gray-50/50">
                          <td className="px-2 py-1.5 text-sm text-gray-600 print:text-[7.5pt]">{new Date(c.created_at).toLocaleDateString('en-GB')}</td>
                          <td className="px-2 py-1.5 text-sm text-gray-600 print:text-[7.5pt]">
                            {c.last_payment_date ? (
                              <div className="flex flex-col">
                                <span>{new Date(c.last_payment_date).toLocaleDateString('en-GB')}</span>
                                {c.last_payment_method && (
                                  <span className="text-[10px] text-gray-400 uppercase font-mono print:text-[6.5pt]">{c.last_payment_method}</span>
                                )}
                              </div>
                            ) : (
                              c.status === 'fully_paid' ? new Date(c.updated_at).toLocaleDateString('en-GB') : '-'
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-sm font-semibold text-gray-800 print:text-[7.5pt] break-words">{c.customer_name}</td>
                          <td className="px-2 py-1.5 text-sm font-mono text-gray-700 print:text-[7.5pt] break-words">{c.vehicle_plate}</td>
                          <td className="px-2 py-1.5 text-sm font-bold text-right text-gray-900 print:text-[7.5pt]">
                            AED {parseFloat(c.amount || 0).toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-sm text-right text-green-600 font-semibold print:text-[7.5pt]">
                            AED {parseFloat(c.total_recovered_amount || (c.amount - c.remaining_amount) || 0).toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-sm font-bold text-right text-red-600 print:text-[7.5pt]">
                            AED {parseFloat(c.remaining_amount || 0).toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-sm text-center print:text-[7.5pt]">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize print:px-1 print:py-0 print:text-[6.5pt] ${
                              c.status === 'fully_paid' ? 'bg-green-100 text-green-800' :
                              c.status === 'partially_paid' ? 'bg-yellow-100 text-yellow-800' :
                              'bg-red-100 text-red-800'
                            }`}>
                              {c.status.replace('_', ' ')}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="8" className="text-center py-6 text-gray-500 text-sm">
                          No credit records found in this range.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
      {/* Cash Register Sessions */}
      {activeTab === 'registers' && (
        <div className="bg-white p-6 rounded-lg shadow">
          {!selectedRegisterReport ? (
            <div>
              <h2 className="text-xl font-bold mb-4">Cash Register Sessions</h2>
              {loadingRegisters ? (
                <div className="text-center py-12 text-gray-500">Loading sessions...</div>
              ) : registers.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-2 text-left">Session ID</th>
                        <th className="px-4 py-2 text-left">Opened By</th>
                        <th className="px-4 py-2 text-left">Opened At</th>
                        <th className="px-4 py-2 text-left">Closed By / At</th>
                        <th className="px-4 py-2 text-left">Status</th>
                        <th className="px-4 py-2 text-right font-bold">Starting Cash</th>
                        <th className="px-4 py-2 text-right font-bold">Closed Amount</th>
                        <th className="px-4 py-2 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registers.map((reg) => (
                        <tr key={reg.id} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-2 font-bold">#{reg.id}</td>
                          <td className="px-4 py-2">{reg.opened_by_name}</td>
                          <td className="px-4 py-2 text-xs">
                            {new Date(reg.opened_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-2 text-xs">
                            {reg.status === 'open' ? (
                              <span className="text-green-600 font-semibold">Session Active</span>
                            ) : (
                              <div>
                                <p>{reg.closed_by_name}</p>
                                <p className="text-gray-400 text-[10px]">
                                  {new Date(reg.closed_at).toLocaleString()}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2">
                            <span className={`px-2 py-0.5 text-xs rounded-full font-bold ${
                              reg.status === 'open' 
                                ? 'bg-green-100 text-green-800' 
                                : 'bg-gray-100 text-gray-800'
                            }`}>
                              {reg.status.toUpperCase()}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-right">
                            AED {parseFloat(reg.opening_balance).toFixed(2)}
                          </td>
                          <td className="px-4 py-2 text-right">
                            {reg.closed_amount !== null 
                              ? `AED ${parseFloat(reg.closed_amount).toFixed(2)}` 
                              : '-'
                            }
                          </td>
                          <td className="px-4 py-2 text-center">
                            <button
                              onClick={() => fetchRegisterReport(reg.id)}
                              className="px-3 py-1 bg-primary-600 hover:bg-primary-700 text-white rounded text-xs font-bold transition"
                            >
                              View Statement
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-12 text-gray-400">
                  No register sessions found.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex justify-between items-center no-print">
                <button
                  onClick={() => setSelectedRegisterReport(null)}
                  className="px-4 py-2 border hover:bg-gray-50 text-gray-750 text-sm font-semibold rounded-lg transition"
                >
                  ← Back to Sessions
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={handleWhatsAppShare}
                    className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-lg transition flex items-center gap-2"
                  >
                    💬 Share via WhatsApp
                  </button>
                  <button
                    onClick={handlePrint}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition flex items-center gap-2"
                  >
                    🖨️ Print Statement
                  </button>
                </div>
              </div>
              
              {/* Printable Cash Register Report Card */}
              <div className="print-full-width mx-auto max-w-3xl p-6 border rounded-2xl bg-white space-y-4 text-black font-mono text-[14px] shadow-sm">
                <div className="text-center pb-3 border-b border-dashed border-gray-400">
                  <h2 className="text-sm font-bold uppercase tracking-wider">Register Details</h2>
                  <p className="text-[10px] text-gray-600 mt-1">
                    ({formatRegisterDate(selectedRegisterReport.opened_at)} - {selectedRegisterReport.closed_at ? formatRegisterDate(selectedRegisterReport.closed_at) : 'Active Session'})
                  </p>
                </div>

                <div className="space-y-2 pt-2">
                  <div className="flex justify-between">
                    <span>Opening Balance</span>
                    <span className="font-semibold">{selectedRegisterReport.opening_balance.toFixed(3)}</span>
                  </div>
                  {user?.role === 'admin' && (
                    <>
                      <div className="flex justify-between">
                        <span>Cash Sale</span>
                        <span>{selectedRegisterReport.cash_payments.sale.toFixed(3)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Cash Recovery</span>
                        <span>{(selectedRegisterReport.cash_payments?.recovery || 0).toFixed(3)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between">
                    <span>Card Sale</span>
                    <span>{selectedRegisterReport.card_payments.sale.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Bank Sale</span>
                    <span>{selectedRegisterReport.bank_transfer.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>TAP Sale</span>
                    <span>{selectedRegisterReport.other_payments.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Credit Sale</span>
                    <span>{selectedRegisterReport.credit_sales.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Credit Sale Recovery</span>
                    <span>{selectedRegisterReport.credit_sale_recovery.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Free Washes Amount</span>
                    <span>{parseFloat(selectedRegisterReport.free_wash_amount || 0).toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Total Expense</span>
                    <span>{selectedRegisterReport.total_expense.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between font-bold border-t border-dashed pt-1.5 mt-1">
                    <span>Total Sales</span>
                    <span>{selectedRegisterReport.total_sales.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Cash In Drawer</span>
                    <span>{selectedRegisterReport.amount_in_cash_drawer.toFixed(3)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Staff Return</span>
                    <span>
                      {(selectedRegisterReport.closed_amount !== null
                        ? selectedRegisterReport.closed_amount
                        : 0.00
                      ).toFixed(3)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Difference Amount</span>
                    <span>
                      {(selectedRegisterReport.closed_amount !== null
                        ? selectedRegisterReport.closed_amount - selectedRegisterReport.amount_in_cash_drawer
                        : 0.00
                      ).toFixed(3)}
                    </span>
                  </div>
                </div>

                {selectedRegisterReport.notes && (
                  <div className="border-t border-dashed pt-2 mt-2 text-[10px] text-gray-600">
                    <p className="font-bold">Notes:</p>
                    <p>{selectedRegisterReport.notes}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Printable Cash Register Report Card (Only visible when printing) */}
      {selectedRegisterReport && (
        <div className="hidden print:block print-card mx-auto max-w-3xl p-6 border rounded-2xl bg-white space-y-4 text-black font-mono text-[14px] shadow-sm">
          <div className="text-center pb-3 border-b border-dashed border-gray-400">
            <h2 className="text-sm font-bold uppercase tracking-wider">Register Details</h2>
            <p className="text-[10px] text-gray-655 mt-1">
              ({formatRegisterDate(selectedRegisterReport.opened_at)} - {selectedRegisterReport.closed_at ? formatRegisterDate(selectedRegisterReport.closed_at) : 'Active Session'})
            </p>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex justify-between">
              <span>Opening Balance</span>
              <span className="font-semibold">{selectedRegisterReport.opening_balance.toFixed(3)}</span>
            </div>
            {user?.role === 'admin' && (
              <>
                <div className="flex justify-between">
                  <span>Cash Sale</span>
                  <span>{selectedRegisterReport.cash_payments.sale.toFixed(3)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Cash Recovery</span>
                  <span>{(selectedRegisterReport.cash_payments?.recovery || 0).toFixed(3)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between">
              <span>Card Sale</span>
              <span>{selectedRegisterReport.card_payments.sale.toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>Bank Sale</span>
              <span>{selectedRegisterReport.bank_transfer.toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>TAP Sale</span>
              <span>{selectedRegisterReport.other_payments.toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>Credit Sale</span>
              <span>{selectedRegisterReport.credit_sales.toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>Credit Sale Recovery</span>
              <span>{selectedRegisterReport.credit_sale_recovery.toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>Free Washes Amount</span>
              <span>{parseFloat(selectedRegisterReport.free_wash_amount || 0).toFixed(3)}</span>
            </div>
            <div className="flex justify-between">
              <span>Total Expense</span>
              <span>{selectedRegisterReport.total_expense.toFixed(3)}</span>
            </div>
            <div className="flex justify-between font-bold border-t border-dashed pt-1.5 mt-1">
              <span>Total Sales</span>
              <span>{selectedRegisterReport.total_sales.toFixed(3)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Cash In Drawer</span>
              <span>{selectedRegisterReport.amount_in_cash_drawer.toFixed(3)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Staff Return</span>
              <span>
                {(selectedRegisterReport.closed_amount !== null
                  ? selectedRegisterReport.closed_amount
                  : 0.00
                ).toFixed(3)}
              </span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Difference Amount</span>
              <span>
                {(selectedRegisterReport.closed_amount !== null
                  ? selectedRegisterReport.closed_amount - selectedRegisterReport.amount_in_cash_drawer
                  : 0.00
                ).toFixed(3)}
              </span>
            </div>
          </div>

          {selectedRegisterReport.notes && (
            <div className="border-t border-dashed pt-2 mt-2 text-[10px] text-gray-600">
              <p className="font-bold">Notes:</p>
              <p>{selectedRegisterReport.notes}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Reports;
