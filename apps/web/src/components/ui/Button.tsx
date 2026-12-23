import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export function Button({
  variant = 'secondary',
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={['ds-button', `ds-button--${variant}`, className].filter(Boolean).join(' ')}
      {...props}
    />
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  compact?: boolean;
}

export function IconButton({
  label,
  compact = false,
  type = 'button',
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={['ds-icon-button', compact ? 'ds-icon-button--compact' : '', className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}
