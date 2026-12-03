import { useState, useEffect } from 'react';
import { X, ShoppingBag, Heart, Star, Store, Plus, Minus, Sparkles, UtensilsCrossed } from 'lucide-react';
import { getItemImage, getFallbackFoodImage } from '../utils/imageHelper';

const DishDetailModal = ({
    dish,
    isOpen,
    onClose,
    onAddToCart,
    isWishlisted = false,
    onToggleWishlist
}) => {
    const [qty, setQty] = useState(1);

    useEffect(() => {
        if (isOpen) setQty(1);
    }, [isOpen, dish?._id, dish?.id]);

    if (!isOpen || !dish) return null;

    const imgSrc = getItemImage(dish);
    const restName = dish.restaurantName || dish.restaurantId?.name || 'Partner Restaurant';
    const description = dish.description && dish.description.trim()
        ? dish.description.trim()
        : `Freshly prepared ${dish.name} crafted with authentic ingredients${dish.category ? ` in our ${dish.category} kitchen` : ''}.`;
    const totalPrice = (Number(dish.price || 0) * qty).toFixed(2);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 w-full max-w-md overflow-hidden flex flex-col max-h-[90vh] transition-colors duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Dish Image Header */}
                <div className="relative aspect-[16/10] w-full bg-slate-100 dark:bg-slate-800 shrink-0 overflow-hidden flex items-center justify-center">
                    {/* Underlying fallback icon in case network fails completely */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-300 dark:text-slate-600">
                        <UtensilsCrossed size={36} />
                        <span className="text-[11px] font-bold mt-1 text-slate-400 dark:text-slate-500">{dish.category || 'Specialty Dish'}</span>
                    </div>

                    <img
                        src={imgSrc || getFallbackFoodImage(dish)}
                        alt={dish.name}
                        loading="lazy"
                        className="relative z-10 w-full h-full object-cover"
                        onError={(e) => {
                            const fallback = getFallbackFoodImage(dish);
                            if (e.currentTarget.src !== fallback) {
                                e.currentTarget.src = fallback;
                            } else {
                                e.currentTarget.style.display = 'none';
                            }
                        }}
                    />

                    {/* Close & Wishlist Buttons */}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close dish details"
                        className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 dark:bg-slate-800/95 hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 shadow-md flex items-center justify-center transition-colors cursor-pointer"
                    >
                        <X size={18} />
                    </button>

                    {onToggleWishlist && (
                        <button
                            type="button"
                            onClick={() => onToggleWishlist(dish)}
                            aria-label="Toggle Wishlist"
                            className={`absolute top-3 left-3 w-9 h-9 rounded-full shadow-md flex items-center justify-center transition-colors cursor-pointer ${
                                isWishlisted ? 'bg-rose-500 text-white' : 'bg-white/95 dark:bg-slate-800/95 text-slate-600 dark:text-slate-300 hover:text-rose-500'
                            }`}
                        >
                            <Heart size={16} className={isWishlisted ? 'fill-white' : ''} />
                        </button>
                    )}

                    {dish.category && (
                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-xs text-white text-[11px] font-bold uppercase tracking-wider">
                            {dish.category}
                        </span>
                    )}
                </div>

                {/* Dish Body & Full Description */}
                <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5A1F] bg-orange-50 dark:bg-orange-950/40 px-2.5 py-0.5 rounded-full border border-orange-100 dark:border-orange-800/60">
                                <Store size={12} /> {restName}
                            </span>
                            {dish.rating ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-200 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-200/70 dark:border-amber-800/60">
                                    <Star size={11} className="fill-amber-400 text-amber-400" /> {dish.rating}
                                </span>
                            ) : (
                                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                                    No reviews yet
                                </span>
                            )}
                        </div>
                        <h3 className="text-xl font-black text-slate-900 dark:text-white leading-snug">{dish.name}</h3>
                    </div>

                    {/* Dish Description */}
                    <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-3.5 border border-slate-200/70 dark:border-slate-700 space-y-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                            <Sparkles size={11} className="text-[#FF5A1F]" /> Dish Description
                        </span>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                            {description}
                        </p>
                    </div>

                    {/* Price & Quantity Row */}
                    <div className="flex items-center justify-between pt-1">
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black text-slate-900 dark:text-white">₹{dish.price}</span>
                            {dish.originalPrice && Number(dish.originalPrice) > Number(dish.price) && (
                                <span className="text-sm font-semibold text-slate-400 line-through">₹{dish.originalPrice}</span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                            <button
                                type="button"
                                onClick={() => setQty((q) => Math.max(1, q - 1))}
                                className="w-8 h-8 rounded-lg bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-2xs hover:bg-slate-50 dark:hover:bg-slate-600 cursor-pointer"
                                aria-label="Decrease quantity"
                            >
                                <Minus size={14} />
                            </button>
                            <span className="w-6 text-center text-sm font-black text-slate-900 dark:text-white">{qty}</span>
                            <button
                                type="button"
                                onClick={() => setQty((q) => q + 1)}
                                className="w-8 h-8 rounded-lg bg-[#FF5A1F] text-white flex items-center justify-center shadow-2xs hover:bg-[#e04f1a] cursor-pointer"
                                aria-label="Increase quantity"
                            >
                                <Plus size={14} />
                            </button>
                        </div>
                    </div>

                    {/* Confirm Add to Cart Button */}
                    <button
                        type="button"
                        onClick={() => {
                            onAddToCart(dish, qty);
                            onClose();
                        }}
                        className="w-full py-3.5 px-4 bg-[#FF5A1F] hover:bg-[#e04f1a] active:scale-[0.99] text-white font-extrabold text-sm rounded-2xl shadow-lg shadow-[#FF5A1F]/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                        <ShoppingBag size={16} />
                        <span>Add {qty > 1 ? `${qty} Items ` : ''}to Cart — ₹{totalPrice}</span>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DishDetailModal;

