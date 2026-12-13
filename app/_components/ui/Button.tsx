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
 * Replaces all ad-hoc button styling with consistent design system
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
    const baseStyles = `
        font-display font-bold uppercase tracking-wider
        border-2 border-[#2C2C2C] rounded-lg
        shadow-[4px_4px_0px_#2C2C2C]
        hover:-translate-x-px hover:-translate-y-px hover:shadow-[5px_5px_0px_#2C2C2C]
        active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#2C2C2C]
        focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-yellow-300/70
        transition-all
        disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:active:translate-x-0 disabled:active:translate-y-0 disabled:active:shadow-[4px_4px_0px_#2C2C2C]
    `.trim().replace(/\s+/g, ' ');

    const variantStyles = {
        primary: 'bg-yellow-300 hover:bg-yellow-400 text-[#2C2C2C]',
        secondary: 'bg-white hover:bg-[#FFF4E5] text-[#2C2C2C]',
        danger: 'bg-red-500 hover:bg-red-600 text-white',
        success: 'bg-green-400 hover:bg-green-500 text-[#2C2C2C]',
        ghost: 'bg-transparent hover:bg-[#FFF4E5] text-[#2C2C2C] border-transparent shadow-none hover:shadow-none active:shadow-none',
    };

    const sizeStyles = {
        sm: 'text-sm py-1.5 px-3',
        md: 'text-base py-2 px-4',
        lg: 'text-lg py-3 px-6',
        xl: 'text-2xl py-4 px-12',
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
