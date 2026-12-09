import { X, Trash2, Plus, Minus, ShoppingBag, ArrowRight } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useNavigate } from 'react-router-dom';
import { getItemImage } from '../utils/imageHelper';

const CartDrawer = () => {
    const { isCartOpen, setIsCartOpen, cartItems, updateQuantity, removeFromCart, clearCart, cartTotal } = useCart();
    const navigate = useNavigate();

    if (!isCartOpen) return null;

    return (
        <>
            {/* Overlay */}
            <div 
                className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[60] transition-opacity"
                onClick={() => setIsCartOpen(false)}
            />
            
            {/* Drawer */}
            <div className="fixed right-0 top-0 bottom-0 w-full md:w-[400px] bg-white dark:bg-slate-900 z-[60] pt-[env(safe-area-inset-top,0px)] shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 transition-colors duration-200">
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-gray-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-orange-100 dark:bg-orange-950/60 rounded-full flex items-center justify-center text-orange-600">
                            <ShoppingBag size={20} />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white font-sans">Your Cart</h2>
                    </div>
                    <div className="flex items-center gap-2">
                        {cartItems.length > 0 && (
                            <button
                                onClick={clearCart}
                                className="text-xs font-semibold text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                title="Empty cart"
                            >
                                Clear All
                            </button>
                        )}
                        <button 
                            onClick={() => setIsCartOpen(false)}
                            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
                        >
                            <X size={24} />
                        </button>
                    </div>
                </div>

                {/* Items */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
                    {cartItems.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-gray-400 space-y-4">
                            <ShoppingBag size={48} className="opacity-20" />
                            <p className="font-medium text-lg text-slate-500 dark:text-slate-400">Your cart is empty</p>
                            <button 
                                onClick={() => { setIsCartOpen(false); navigate('/menu'); }}
                                className="text-orange-600 font-bold hover:underline cursor-pointer"
                            >
                                Browse Menu
                            </button>
                        </div>
                    ) : (
                        cartItems.map((item) => (
                            <div key={item.id} className="flex gap-4 bg-white dark:bg-slate-900">
                                <div className="w-20 h-20 rounded-xl bg-gray-100 dark:bg-slate-800 overflow-hidden shrink-0 border border-gray-100 dark:border-slate-800 flex items-center justify-center">
                                    {getItemImage(item) ? (
                                        <img 
                                            src={getItemImage(item)} 
                                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                            alt={item.name} 
                                            className="w-full h-full object-cover" 
                                        />
                                    ) : (
                                        <span className="text-2xl opacity-40">🍽️</span>
                                    )}
                                </div>
                                <div className="flex-1 flex flex-col justify-between">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <h3 className="font-bold text-gray-900 dark:text-white leading-tight">{item?.name || 'Menu Item'}</h3>
                                            <p className="text-orange-600 font-bold text-sm mt-1">₹{(Number(item?.price) || 0).toFixed(2)}</p>
                                        </div>
                                        <button 
                                            onClick={() => removeFromCart(item.id)}
                                            className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 p-1.5 rounded-lg transition-colors cursor-pointer"
                                            title="Delete Item"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className="flex items-center bg-gray-50 dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-slate-700">
                                            <button 
                                                onClick={() => updateQuantity(item.id, -1)}
                                                className="w-8 h-8 flex items-center justify-center text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors rounded-l-lg cursor-pointer"
                                            >
                                                <Minus size={14} />
                                            </button>
                                            <span className="w-8 text-center text-sm font-bold text-gray-900 dark:text-white">{item.quantity}</span>
                                            <button 
                                                onClick={() => updateQuantity(item.id, 1)}
                                                className="w-8 h-8 flex items-center justify-center text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors rounded-r-lg cursor-pointer"
                                            >
                                                <Plus size={14} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Footer */}
                {cartItems.length > 0 && (
                    <div className="p-6 border-t border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-900/90 space-y-4">
                        <div className="flex justify-between items-center text-gray-500 dark:text-slate-400 font-medium">
                            <span>Subtotal</span>
                            <span className="text-gray-900 dark:text-white font-bold">₹{cartTotal.toFixed(2)}</span>
                        </div>
                        <p className="text-xs text-gray-400 dark:text-slate-500 text-center">Taxes and discounts calculated at checkout.</p>
                        <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/50 rounded-xl px-3 py-2 text-center">
                            Home Delivery is available only within a 5 km radius of the restaurant.
                        </p>
                        <button 
                            onClick={() => { setIsCartOpen(false); navigate('/checkout'); }}
                            className="w-full bg-orange-600 hover:bg-orange-700 text-white py-4 rounded-xl font-bold flex justify-center items-center gap-2 transition-all shadow-lg shadow-orange-600/20 active:scale-[0.98] cursor-pointer"
                        >
                            Proceed to Checkout <ArrowRight size={18} />
                        </button>
                    </div>
                )}
            </div>
        </>
    );
};

export default CartDrawer;
