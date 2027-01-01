import type { ComponentType, ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes,
  HTMLAttributes, Ref, MouseEvent } from 'react';
import type { PluginApi, PluginTheme, PluginGenerationTarget, PluginModelSelection } from './index.js';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'b1' | 'b2' | 'b3' | 'b4'; emphasis?: 'tonal' | 'filled' | 'outlined'; size?: 'sm' | 'md' | 'lg';
  pill?: boolean; borderless?: boolean; fullWidth?: boolean; active?: boolean; icon?: ReactNode;
  iconRight?: ReactNode; iconSize?: number; tooltip?: ReactNode;
}
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: ReactNode; hint?: ReactNode; size?: 'sm' | 'md'; icon?: ReactNode; trailing?: ReactNode;
  pill?: boolean; mono?: boolean; onClear?: () => void; clearTitle?: string; tooltip?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
}
export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode; headerRight?: ReactNode; hint?: ReactNode; monospace?: boolean; mono?: boolean;
  status?: '' | 'invalid' | 'warning'; wrapClassName?: string; textareaRef?: Ref<HTMLTextAreaElement>;
}
export interface SwitchProps {
  checked?: boolean; onChange?: (checked: boolean) => void; label?: ReactNode; inlineLabel?: ReactNode;
  description?: ReactNode; disabled?: boolean; busy?: boolean; bare?: boolean; size?: 'sm' | 'md';
  title?: string; className?: string;
}
export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'tonal' | 'saved' | 'warning' | 'danger' | 'outlined'; size?: 'xs' | 'sm' | 'md';
  mono?: boolean; muted?: boolean; counter?: boolean; icon?: ReactNode; iconSize?: number; tooltip?: ReactNode;
}
export interface CheckboxProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'onChange'> {
  checked?: boolean; onChange?: (checked: boolean, event: MouseEvent | import('react').KeyboardEvent) => void;
  disabled?: boolean; variant?: 'plain' | 'overlay'; size?: 'sm' | 'md'; label?: ReactNode; interactive?: boolean;
}
export const Button: ComponentType<ButtonProps>;
export const Input: ComponentType<InputProps>;
export const Textarea: ComponentType<TextareaProps>;
export const Switch: ComponentType<SwitchProps>;
export const Badge: ComponentType<BadgeProps>;
export const Checkbox: ComponentType<CheckboxProps>;
export interface PluginModelPickerProps {
  targets: PluginGenerationTarget[]; value: PluginModelSelection | null;
  onChange: (value: PluginModelSelection) => void; disabled?: boolean;
  label?: string; placeholder?: string; className?: string;
}
export const PluginModelPicker: ComponentType<PluginModelPickerProps>;
export function mountPluginPanel(api: PluginApi, element: HTMLElement, component: ComponentType<{ api: PluginApi }>): Promise<void>;
export function usePluginTheme(api: PluginApi): Pick<PluginTheme, 'mode' | 'reducedMotion'> | null;
