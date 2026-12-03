import { useState, useEffect } from 'react';
import { Plus, Search, Edit2, Trash2, Tag, Image as ImageIcon, X, ListTree, UtensilsCrossed } from 'lucide-react';
import toast from 'react-hot-toast';
import ConfirmModal from '../../components/ConfirmModal';
import CategoryManagement from './CategoryManagement';
import { useAuth } from '../../context/AuthContext';
import { getItemImage } from '../../utils/imageHelper';

const MenuManagement = () => {
    const { api, user, restaurant } = useAuth();
    const currentRId = user?.restaurantId || restaurant?._id || (typeof user?.restaurant === 'object' ? user.restaurant?._id : user?.restaurant);
    const [activeSection, setActiveSection] = useState('items');
    const [menuItems, setMenuItems] = useState(() => {
        try {
            const cached = currentRId ? sessionStorage.getItem(`restosys_admin_menu_cache_${currentRId}`) : null;
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [categories, setCategories] = useState(() => {
        try {
            const cached = currentRId ? sessionStorage.getItem(`restosys_admin_categories_cache_${currentRId}`) : null;
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('All Categories');
    const [statusFilter, setStatusFilter] = useState('All Statuses');
    
    // Modal state
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [formData, setFormData] = useState({
        name: '',
        description: '',
        price: '',
        category: 'Main Course',
        isActive: true,
        image: '',
        tags: ''
    });

    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => {},
        isDestructive: true
    });

    const fetchMenu = async () => {
        try {
            const rId = user?.restaurantId || restaurant?._id || (typeof user?.restaurant === 'object' ? user.restaurant?._id : user?.restaurant);
            const params = new URLSearchParams();
            if (rId) params.append('restaurantId', rId);
            params.append('forStaff', 'true');

            const [menuRes, catRes] = await Promise.all([
                api.get(`/menu?${params.toString()}`).catch(() => ({ data: [] })),
                api.get('/categories').catch(() => ({ data: [] }))
            ]);
            let mList = menuRes.data || [];
            
            // Strictly scope to current restaurant: never display items belonging to other outlets
            if (rId && user?.role !== 'SuperAdmin') {
                mList = mList.filter(item => {
                    const itemRid = typeof item.restaurantId === 'object' ? item.restaurantId?._id : item.restaurantId;
                    return !itemRid || String(itemRid) === String(rId);
                });
            }

            const cList = catRes.data || [];
            setMenuItems(mList);
            setCategories(cList);
            if (rId) {
                try {
                    sessionStorage.setItem(`restosys_admin_menu_cache_${rId}`, JSON.stringify(mList));
                    sessionStorage.setItem(`restosys_admin_categories_cache_${rId}`, JSON.stringify(cList));
                } catch (_) {}
            }
        } catch (error) {
            console.error('Failed to fetch menu items', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchMenu();
    }, [api, currentRId]);

    const handleDelete = (id) => {
        setConfirmModal({
            isOpen: true,
            title: 'Delete Menu Item',
            message: 'Are you sure you want to completely remove this menu item?',
            onConfirm: async () => {
                try {
                    await api.delete(`/menu/${id}`);
                    setMenuItems(prev => prev.filter(item => item._id !== id));
                    toast.success('Menu item deleted successfully');
                    fetchMenu();
                } catch (error) {
                    console.error('Failed to delete item', error);
                    const errorMsg = error.response?.data?.message || 'Failed to delete item';
                    toast.error(errorMsg);
                }
            },
            isDestructive: true
        });
    };

    const handleEditClick = (item) => {
        setEditingItem(item._id);
        setFormData({
            name: item.name,
            description: item.description || '',
            price: item.price,
            category: item.category,
            isActive: item.isActive,
            image: item.image || '',
            tags: item.tags ? item.tags.join(', ') : ''
        });
        setIsModalOpen(true);
    };

    const handleAddClick = () => {
        setEditingItem(null);
        setFormData({
            name: '',
            description: '',
            price: '',
            category: 'Meal',
            isActive: true,
            image: '',
            tags: ''
        });
        setIsModalOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        
        if (!formData.name.trim()) {
            return toast.error("Item name is required");
        }
        if (!formData.price || isNaN(Number(formData.price)) || Number(formData.price) < 0) {
            return toast.error("Valid price is required");
        }
        
        const rId = user?.restaurantId || restaurant?._id || (typeof user?.restaurant === 'object' ? user.restaurant?._id : user?.restaurant);
        const payload = {
            ...formData,
            price: Number(formData.price),
            tags: formData.tags ? formData.tags.split(',').map(t => t.trim()).filter(Boolean) : []
        };
        if (rId) {
            payload.restaurantId = rId;
        }
        if (user?.branchId) {
            payload.branchId = user.branchId;
        }

        try {
            if (editingItem) {
                await api.put(`/menu/${editingItem}`, payload);
            } else {
                await api.post('/menu', payload);
            }
            fetchMenu();
            setIsModalOpen(false);
            toast.success(editingItem ? 'Menu item updated' : 'Menu item created');
        } catch (error) {
            console.error('Failed to save menu item', error);
            toast.error(error.response?.data?.message || 'Failed to save menu item');
        }
    };

    const filteredMenu = menuItems.filter(item => {
        const query = searchQuery.toLowerCase();
        const matchesSearch = !query || 
                              (item.name && String(item.name).toLowerCase().includes(query)) || 
                              (item.description && String(item.description).toLowerCase().includes(query)) ||
                              (item.tags && Array.isArray(item.tags) && item.tags.some(t => String(t).toLowerCase().includes(query)));
        const matchesCategory = categoryFilter === 'All Categories' || item.category === categoryFilter;
        let matchesStatus = true;
        if (statusFilter === 'Available') matchesStatus = item.isActive;
        if (statusFilter === 'Unavailable') matchesStatus = !item.isActive;
        
        return matchesSearch && matchesCategory && matchesStatus;
    });

    return (
        <div className="space-y-6 relative">
            <ConfirmModal 
                {...confirmModal} 
                onClose={() => setConfirmModal({...confirmModal, isOpen: false})} 
            />
            {/* Header & Unified Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-800 dark:text-slate-100" style={{ fontFamily: 'Poppins, sans-serif' }}>Menu &amp; Category Management</h2>
                    <p className="text-gray-500 text-sm mt-1 dark:text-slate-400">Manage your restaurant&apos;s digital menu items and categories in one place.</p>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 shrink-0">
                    <div className="flex p-1 bg-gray-100 rounded-xl border border-gray-200 dark:border-slate-800">
                        <button
                            type="button"
                            onClick={() => setActiveSection('items')}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                activeSection === 'items' ? 'bg-white text-green-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                            }`}
                        >
                            <UtensilsCrossed size={14} /> Menu Items ({menuItems.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveSection('categories')}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                activeSection === 'categories' ? 'bg-white text-green-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                            }`}
                        >
                            <ListTree size={14} /> Categories ({categories.length})
                        </button>
                    </div>
                    {activeSection === 'items' && (
                        <button 
                            onClick={handleAddClick}
                            className="bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-xl font-medium transition-colors flex items-center gap-2 text-sm shadow-sm cursor-pointer"
                        >
                            <Plus size={18} /> Add Menu Item
                        </button>
                    )}
                </div>
            </div>

            {activeSection === 'categories' ? (
                <CategoryManagement embedded={true} onUpdated={fetchMenu} />
            ) : (
                <>

            {/* Controls */}
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap gap-4 justify-between items-center dark:bg-slate-900 dark:border-slate-800">
                <div className="relative w-full md:w-80">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                    <input 
                        type="text" 
                        placeholder="Search menu items..." 
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                    />
                </div>
                <div className="flex gap-3">
                    <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="bg-gray-50 border border-gray-200 text-gray-600 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-green-500 dark:bg-slate-950 dark:text-slate-300 dark:border-slate-800">
                        <option>All Categories</option>
                        <option value="Meal">Meal</option>
                        <option value="Starter">Starter</option>
                        <option value="Pizza">Pizza</option>
                        <option value="Burger">Burger</option>
                        <option value="Dessert">Dessert</option>
                        <option value="Drink">Drink</option>
                        <option value="Beverages">Beverages</option>
                        {categories.map(c => (
                            !['Meal','Starter','Pizza','Burger','Dessert','Drink','Beverages'].includes(c.name) && (
                                <option key={c._id || c.name} value={c.name}>{c.name}</option>
                            )
                        ))}
                    </select>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="bg-gray-50 border border-gray-200 text-gray-600 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-green-500 dark:bg-slate-950 dark:text-slate-300 dark:border-slate-800">

                        <option>All Statuses</option>
                        <option>Available</option>
                        <option>Unavailable</option>
                    </select>
                </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden dark:bg-slate-900 dark:border-slate-800">
                <div className="overflow-x-auto">
                    <table className="w-full text-left whitespace-nowrap">
                        <thead className="bg-gray-50 border-b border-gray-100 dark:bg-slate-950 dark:border-slate-800">
                            <tr>
                                <th className="px-6 py-4 text-xs font-semibold text-gray-500 uppercase tracking-wider dark:text-slate-400">Item Name</th>
                                <th className="px-6 py-4 text-xs font-semibold text-gray-500 uppercase tracking-wider dark:text-slate-400">Category</th>
                                <th className="px-6 py-4 text-xs font-semibold text-gray-500 uppercase tracking-wider dark:text-slate-400">Price</th>
                                <th className="px-6 py-4 text-xs font-semibold text-gray-500 uppercase tracking-wider dark:text-slate-400">Status</th>
                                <th className="px-6 py-4 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right dark:text-slate-400">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {loading ? (
                                <tr>
                                    <td colSpan="5" className="text-center py-10 text-gray-500 dark:text-slate-400">
                                        <div className="flex justify-center">
                                            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-green-600"></div>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredMenu.length === 0 ? (
                                <tr>
                                    <td colSpan="5" className="text-center py-10 text-gray-500 dark:text-slate-400">No menu items found.</td>
                                </tr>
                            ) : filteredMenu.map(item => (
                                <tr key={item._id} className="hover:bg-gray-50/50 transition-colors">
                                    <td className="px-6 py-4">
                                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 shrink-0">
                                            <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400 shrink-0 overflow-hidden border border-gray-200 dark:border-slate-800">
                                                <img 
                                                    src={getItemImage(item)} 
                                                    onError={(e) => { e.target.onerror = null; e.target.src = getItemImage({ ...item, image: '' }); }}
                                                    alt={item.name} 
                                                    className="w-full h-full object-cover"
                                                />
                                            </div>
                                            <div>
                                                <p className="font-semibold text-gray-900 dark:text-white">{item.name}</p>
                                                {item.tags && item.tags.length > 0 && (
                                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded text-white bg-green-600`}>
                                                        {item.tags[0]}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4">
                                        <span className="inline-flex items-center gap-1.5 text-sm text-gray-600 bg-gray-100 px-2.5 py-1 rounded-md dark:text-slate-300">
                                            <Tag size={14} className="text-gray-400" />
                                            {item.category}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-sm font-bold text-gray-900 dark:text-white" style={{ fontFamily: 'Manrope, sans-serif' }}>
                                        ₹{item.price.toFixed(2)}
                                    </td>
                                    <td className="px-6 py-4">
                                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${item.isActive ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-red-100 text-red-700 border border-red-200'}`}>
                                            {item.isActive ? '● Available' : '○ Unavailable'}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="flex items-center justify-end gap-3">
                                            <button 
                                                onClick={() => handleEditClick(item)}
                                                className="text-gray-400 hover:text-blue-600 transition-colors" 
                                                title="Edit"
                                            >
                                                <Edit2 size={18} />
                                            </button>
                                            <button 
                                                onClick={() => handleDelete(item._id)}
                                                className="text-gray-400 hover:text-red-600 transition-colors" 
                                                title="Delete"
                                            >
                                                <Trash2 size={18} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Add/Edit Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={() => setIsModalOpen(false)}></div>
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col dark:bg-slate-900 border border-gray-100 dark:border-slate-800">
                        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/70 shrink-0 dark:border-slate-800 dark:bg-slate-900">
                            <h3 className="font-bold text-gray-900 text-base dark:text-white">{editingItem ? 'Edit Menu Item' : 'Add New Item'}</h3>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer">
                                <X size={18} />
                            </button>
                        </div>
                        
                        <form id="menu-form" onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
                            <div className="overflow-y-auto p-6 space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Item Name *</label>
                                        <input 
                                            type="text" 
                                            value={formData.name}
                                            onChange={(e) => setFormData({...formData, name: e.target.value})}
                                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                            placeholder="e.g. Margherita Pizza"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Category *</label>
                                        <select 
                                            value={formData.category}
                                            onChange={(e) => setFormData({...formData, category: e.target.value})}
                                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                        >
                                            <option value="Meal">Meal</option>
                                            <option value="Starter">Starter</option>
                                            <option value="Pizza">Pizza</option>
                                            <option value="Burger">Burger</option>
                                            <option value="Dessert">Dessert</option>
                                            <option value="Drink">Drink</option>
                                            <option value="Beverages">Beverages</option>
                                            {categories.map(c => (
                                                !['Meal','Starter','Pizza','Burger','Dessert','Drink','Beverages'].includes(c.name) && (
                                                    <option key={c._id || c.name} value={c.name}>{c.name}</option>
                                                )
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Price (₹) *</label>
                                        <input 
                                            type="number" 
                                            step="0.01"
                                            min="0"
                                            value={formData.price}
                                            onChange={(e) => setFormData({...formData, price: e.target.value})}
                                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                            placeholder="0.00"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Tags (Comma separated)</label>
                                        <input 
                                            type="text" 
                                            value={formData.tags}
                                            onChange={(e) => setFormData({...formData, tags: e.target.value})}
                                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                            placeholder="e.g. Vegetarian, Spicy"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Description</label>
                                    <textarea 
                                        rows="2"
                                        value={formData.description}
                                        onChange={(e) => setFormData({...formData, description: e.target.value})}
                                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all resize-none dark:bg-slate-950 dark:border-slate-800"
                                        placeholder="Brief description of the dish..."
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                    <div className="sm:col-span-2">
                                        <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5 dark:text-slate-300">Image URL or Upload</label>
                                        <input 
                                            type="text" 
                                            value={formData.image}
                                            onChange={(e) => setFormData({...formData, image: e.target.value})}
                                            className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                            placeholder="https://example.com/image.jpg"
                                        />
                                    </div>
                                    <div>
                                        <label className="w-full h-[42px] px-3 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer border border-gray-200 dark:border-slate-700 transition-colors">
                                            <span>{formData.image ? 'Replace Image' : 'Upload Image'}</span>
                                            <input
                                                type="file"
                                                accept="image/jpeg,image/png,image/webp,image/gif"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (!file) return;
                                                    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
                                                    if (!allowedTypes.includes(file.type)) {
                                                        toast.error('Only JPG, PNG, WebP, or GIF images are allowed.');
                                                        return;
                                                    }
                                                    if (file.size > 2 * 1024 * 1024) {
                                                        toast.error('Image must be under 2 MB');
                                                        return;
                                                    }
                                                    const reader = new FileReader();
                                                    reader.onload = () => setFormData(prev => ({ ...prev, image: String(reader.result || '') }));
                                                    reader.onerror = () => toast.error('Failed to read image file.');
                                                    reader.readAsDataURL(file);
                                                    e.target.value = '';
                                                }}
                                            />
                                        </label>
                                    </div>
                                </div>

                                {formData.image && (
                                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-slate-950 border border-gray-200 dark:border-slate-800">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <img src={formData.image} alt="Preview" className="w-12 h-12 rounded-lg object-cover border border-gray-200 dark:border-slate-700 shrink-0" onError={(e) => { e.target.style.display = 'none'; }} />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-gray-700 dark:text-slate-200">Image Preview Ready</p>
                                                <p className="text-[11px] text-gray-400 truncate max-w-[220px]">{formData.image.startsWith('data:') ? 'Uploaded from device' : formData.image}</p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setFormData(prev => ({ ...prev, image: '' }))}
                                            className="px-2.5 py-1 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer shrink-0"
                                        >
                                            Remove
                                        </button>
                                    </div>
                                )}

                                <div className="flex items-center justify-between pt-1">
                                    <div className="flex items-center gap-2.5">
                                        <label className="relative flex items-center cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                id="isActive"
                                                checked={formData.isActive}
                                                onChange={(e) => setFormData({...formData, isActive: e.target.checked})}
                                                className="sr-only peer" 
                                            />
                                            <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
                                        </label>
                                        <label htmlFor="isActive" className="text-xs font-bold text-gray-700 cursor-pointer dark:text-slate-200">
                                            Item is Available (Active)
                                        </label>
                                    </div>
                                </div>
                            </div>
                            
                            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3 bg-gray-50/70 shrink-0 dark:border-slate-800 dark:bg-slate-900">
                                <button 
                                    type="button" 
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-5 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold rounded-xl transition-colors text-sm shadow-sm cursor-pointer dark:bg-slate-900 dark:text-slate-200 dark:border-slate-800"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit" 
                                    className="px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-sm shadow-green-600/20 transition-colors text-sm cursor-pointer"
                                >
                                    {editingItem ? 'Save Changes' : 'Create Item'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
                </>
            )}
        </div>
    );
};

export default MenuManagement;
