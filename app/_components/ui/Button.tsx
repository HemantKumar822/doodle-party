'use client';

import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'ghost';
    size?: 'sm' | 'md' | 'lg' | 'xl';
    fullWidth?: boolean;
    animate?: boolean;
    children: React.ReactNode;
}

/**
 * Standardized Doodle Button Component
 * Uses Ink-Press physics, #2C2C2C borders, and Fredoka heading typography.
 */
export default function Button({
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    animate = false,
    className = '',
    children,
    disabled,
    ...props
}: ButtonProps) {
    const isGhost = variant === 'ghost';

    const baseStyles = isGhost
        ? 'font-heading font-bold tracking-wide rounded-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-yellow-300/70 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'
        : 'font-heading font-bold tracking-wide rounded-xl ink-press focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-yellow-300/70 cursor-pointer';

    const variantStyles = {
        primary: 'bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C]',
        secondary: 'bg-paper hover:bg-[#FFF4E5] text-[#2C2C2C]',
        danger: 'bg-red-600 hover:bg-red-700 text-white',
        success: 'bg-green-400 hover:bg-green-500 text-[#2C2C2C]',
        ghost: 'bg-transparent hover:bg-[#FFF4E5] text-[#2C2C2C]',
    };

    const sizeStyles = {
        sm: 'text-sm py-1.5 px-3',
        md: 'text-base py-2 px-4',
        lg: 'text-lg py-3 px-6',
        xl: 'text-xl py-4 px-10',
    };

    const widthStyles = fullWidth ? 'w-full' : '';
    const animateStyles = animate && !disabled ? 'animate-wobble' : '';

    return (
        <button
            className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${widthStyles} ${animateStyles} ${className}`}
            disabled={disabled}
            {...props}
        >
            {children}
        </button>
    );
}
