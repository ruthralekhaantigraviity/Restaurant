import { useState, useEffect } from 'react';
import { FileText, Printer, FileDown, CheckCircle, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';

const ManagerReports = () => {
    const { api, user } = useAuth();
    const [reportType, setReportType] = useState('1'); // 1: Daily Sales, 2: Item Performance, 3: Staff Performance, 4: Tax & Compliance
    const [startDate, setStartDate] = useState(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
    const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
    const [reportData, setReportData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [branches, setBranches] = useState([]);
    const [selectedBranch, setSelectedBranch] = useState('');

    const fetchBranches = async () => {
        try {
            const res = await api.get('/branches');
            setBranches(res.data);
            if (res.data.length > 0) {
                setSelectedBranch(user.branchId?._id || user.branchId || res.data[0]._id);
            }
        } catch (err) {
            console.error(err);
        }
    };

    useEffect(() => {
        fetchBranches();
    }, []);

    const handleGenerateReport = async () => {
        try {
            setLoading(true);
            setReportData(null);
            const res = await api.post('/reports/generate', {
                reportType: Number(reportType),
                startDate,
                endDate,
                branch: selectedBranch
            });
            setReportData(res.data);
            // Report loaded directly into view without annoying popup toast
        } catch (err) {
            console.error(err);
            if (err.response?.data?.message) {
                toast.error(err.response.data.message);
            } else {
                toast.error('Failed to generate report');
            }
        } finally {
            setLoading(false);
        }
    };

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="w-full max-w-[1600px] mx-auto space-y-4 sm:space-y-6 pb-12 font-sans">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-6 no-print">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'Poppins, sans-serif' }}>Branch Reports</h2>
                    <p className="text-gray-500 text-sm mt-1">Generate dynamic operational, sales, and compliance reports.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 print:block">
                {/* Configuration Panel */}
                <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-4 h-fit no-print">
                    <h3 className="font-bold text-gray-900 text-lg mb-2 flex items-center gap-2">
                        <FileText size={20} className="text-green-600" /> Configure Report
                    </h3>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Report Type</label>
                        <select 
                            value={reportType} 
                            onChange={(e) => setReportType(e.target.value)}
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500"
                        >
                            <option value="1">Daily Sales Summary</option>
                            <option value="2">Item Performance</option>
                            <option value="3">Staff Performance</option>
                            <option value="4">Tax & Compliance</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Branch</label>
                        <select 
                            value={selectedBranch} 
                            onChange={(e) => setSelectedBranch(e.target.value)}
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500"
                        >
                            <option value="All Branches">All Branches</option>
                            {branches.map(b => (
                                <option key={b._id} value={b._id}>{b.name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Start Date</label>
                            <input 
                                type="date" 
                                max={new Date().toLocaleDateString('en-CA')}
                                value={startDate}
                                onChange={(e) => {
                                    const maxToday = new Date().toLocaleDateString('en-CA');
                                    setStartDate(e.target.value > maxToday ? maxToday : e.target.value);
                                }}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-green-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">End Date</label>
                            <input 
                                type="date" 
                                max={new Date().toLocaleDateString('en-CA')}
                                value={endDate}
                                onChange={(e) => {
                                    const maxToday = new Date().toLocaleDateString('en-CA');
                                    setEndDate(e.target.value > maxToday ? maxToday : e.target.value);
                                }}
                                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-green-500"
                            />
                        </div>
                    </div>

                    <button 
                        onClick={handleGenerateReport} 
                        disabled={loading}
                        className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 text-sm disabled:opacity-50"
                    >
                        {loading ? <RefreshCw className="animate-spin" size={16} /> : <CheckCircle size={16} />} 
                        Generate Report
                    </button>
                </div>

                {/* Report Output Screen */}
                <div className="lg:col-span-3 bg-white rounded-2xl border border-gray-100 shadow-sm p-6 flex flex-col min-h-[450px] print:col-span-4 print:border-none print:shadow-none print:p-0 print:min-h-0">
                    {loading ? (
                        <div className="flex-1 flex flex-col justify-center items-center text-gray-400 space-y-2">
                            <RefreshCw className="animate-spin text-green-600" size={32} />
                            <p className="text-sm font-medium">Aggregating database closing registers...</p>
                        </div>
                    ) : !reportData ? (
                        <div className="flex-1 flex flex-col justify-center items-center text-gray-400 space-y-2">
                            <FileText size={48} className="text-gray-300" />
                            <p className="text-sm font-medium">Select parameters and click generate to view details.</p>
                        </div>
                    ) : (
                        <div className="space-y-6 flex-1 flex flex-col justify-between" id="printable-report">
                            <div>
                                <div className="flex justify-between items-start border-b border-gray-100 pb-4 mb-4">
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-900">
                                            {reportType === '1' && 'Daily Sales Summary Report'}
                                            {reportType === '2' && 'Item Sales & Performance Report'}
                                            {reportType === '3' && 'Staff Performance & Sales Report'}
                                            {reportType === '4' && 'Tax Liability & Compliance Report'}
                                        </h3>
                                        <p className="text-xs text-gray-500 mt-1">Period: {new Date(startDate).toLocaleDateString()} to {new Date(endDate).toLocaleDateString()}</p>
                                    </div>
                                    <div className="flex gap-2 no-print">
                                        <button 
                                            type="button"
                                            onClick={() => {
                                                if (!reportData?.data || reportData.data.length === 0) {
                                                    toast.error('No report data to export');
                                                    return;
                                                }
                                                const rowsData = reportData.data;
                                                const headers = Array.from(new Set(rowsData.flatMap(r => Object.keys(r || {}))));
                                                const formatCell = (val) => {
                                                    if (val === null || val === undefined) return '""';
                                                    const str = typeof val === 'object' ? (val.name || val.title || JSON.stringify(val)) : String(val);
                                                    return `"${str.replace(/"/g, '""')}"`;
                                                };
                                                const rows = rowsData.map(item => headers.map(h => formatCell(item[h])).join(','));
                                                const csv = '\uFEFF' + [headers.map(h => formatCell(h)).join(','), ...rows].join('\n');
                                                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                                                const url = URL.createObjectURL(blob);
                                                const a = document.createElement('a');
                                                a.href = url;
                                                a.download = `Branch_Report_${reportType}_${new Date().toISOString().split('T')[0]}.csv`;
                                                document.body.appendChild(a);
                                                a.click();
                                                document.body.removeChild(a);
                                                setTimeout(() => URL.revokeObjectURL(url), 1000);
                                                toast.success('Report exported to CSV successfully!');
                                            }}
                                            className="bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                                        >
                                            <FileDown size={14} /> Export CSV
                                        </button>
                                        <button type="button" onClick={handlePrint} className="bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer">
                                            <Printer size={14} /> Print
                                        </button>
                                    </div>
                                </div>

                                {/* Dynamic Tables */}
                                <div className="overflow-x-auto border border-gray-100 rounded-xl">
                                    <table className="w-full text-left text-sm">
                                        {reportType === '1' && (
                                            <>
                                                <thead className="bg-gray-50/70 border-b border-gray-100 text-gray-500 font-bold">
                                                    <tr>
                                                        <th className="p-3">Date</th>
                                                        <th className="p-3 text-center">Orders Processed</th>
                                                        <th className="p-3 text-right">Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100 font-semibold text-gray-700">
                                                    {reportData.data.map((row, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-3">{row.date || row._id}</td>
                                                            <td className="p-3 text-center">{row.totalOrders ?? row.orderCount ?? 0}</td>
                                                            <td className="p-3 text-right text-green-700">₹{(row.netSales ?? row.totalRevenue ?? 0).toFixed(2)}</td>
                                                        </tr>
                                                    ))}
                                                    {reportData.data.length === 0 && (
                                                        <tr><td colSpan={3} className="p-6 text-center text-gray-400">No sales records in selected range.</td></tr>
                                                    )}
                                                </tbody>
                                            </>
                                        )}

                                        {reportType === '2' && (
                                            <>
                                                <thead className="bg-gray-50/70 border-b border-gray-100 text-gray-500 font-bold">
                                                    <tr>
                                                        <th className="p-3">Item Name</th>
                                                        <th className="p-3 text-center">Quantity Sold</th>
                                                        <th className="p-3 text-right">Total Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100 font-semibold text-gray-700">
                                                    {reportData.data.map((row, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-3">{row.name || 'Custom Item'}</td>
                                                            <td className="p-3 text-center">{row.quantitySold}</td>
                                                            <td className="p-3 text-right text-green-700">₹{(row.totalRevenue || 0).toFixed(2)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </>
                                        )}

                                        {reportType === '3' && (
                                            <>
                                                <thead className="bg-gray-50/70 border-b border-gray-100 text-gray-500 font-bold">
                                                    <tr>
                                                        <th className="p-3">Staff Name</th>
                                                        <th className="p-3 text-center">Orders Handled</th>
                                                        <th className="p-3 text-right">Total Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100 font-semibold text-gray-700">
                                                    {reportData.data.map((row, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-3">{row.staffName}</td>
                                                            <td className="p-3 text-center">{row.ordersHandled}</td>
                                                            <td className="p-3 text-right text-green-700">₹{(row.totalRevenue || 0).toFixed(2)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </>
                                        )}

                                        {reportType === '4' && (
                                            <>
                                                <thead className="bg-gray-50/70 border-b border-gray-100 text-gray-500 font-bold">
                                                    <tr>
                                                        <th className="p-3">Date</th>
                                                        <th className="p-3 text-right">Taxable Sales</th>
                                                        <th className="p-3 text-right font-extrabold text-red-600">Tax Collected (5%)</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-100 font-semibold text-gray-700">
                                                    {reportData.data.map((row, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-3">{row._id}</td>
                                                            <td className="p-3 text-right">₹{(row.taxableSales || 0).toFixed(2)}</td>
                                                            <td className="p-3 text-right text-red-600">₹{(row.taxCollected || 0).toFixed(2)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </>
                                        )}
                                    </table>
                                </div>
                            </div>

                            <div className="border-t border-gray-100 pt-4 flex justify-between items-center text-xs text-gray-400">
                                <span>Generated: {new Date(reportData.generatedAt).toLocaleString()}</span>
                                <span className="italic font-bold">Confidential - Branch Closing Manifest</span>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ManagerReports;
