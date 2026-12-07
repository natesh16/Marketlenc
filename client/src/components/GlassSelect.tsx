import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type OptionProps = { value?: string | number; disabled?: boolean; children?: ReactNode };
type ChangeEvent = { target: { value: string } };
type GlassSelectProps = {
  value?: string | number;
  onChange?: (event: ChangeEvent) => void;
  children: ReactNode;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
};

/** Accessible custom select with a glass option panel (native option popups cannot be styled consistently). */
export default function GlassSelect({ value = '', onChange, children, disabled, required, name, className = '', style, 'aria-label': ariaLabel }: GlassSelectProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const options = useMemo(() => Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionProps>(child) || child.type !== 'option') return [];
    return [{ value: String(child.props.value ?? ''), label: child.props.children, disabled: Boolean(child.props.disabled) }];
  }), [children]);
  const selectedIndex = Math.max(0, options.findIndex((item) => item.value === String(value)));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const update = () => {
      if (triggerRef.current) setRect(triggerRef.current.getBoundingClientRect());
    };
    const closeOutside = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    update();
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open]);

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange?.({ target: { value: option.value } });
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setActive(selectedIndex);
        setOpen(true);
      } else {
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        let next = active;
        for (let i = 0; i < options.length; i += 1) {
          next = (next + delta + options.length) % options.length;
          if (!options[next]?.disabled) break;
        }
        setActive(next);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (open) { event.preventDefault(); choose(active); }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault(); setOpen(false);
    } else if (event.key === 'Home' && open) {
      event.preventDefault(); setActive(0);
    } else if (event.key === 'End' && open) {
      event.preventDefault(); setActive(Math.max(0, options.length - 1));
    }
  }

  const menu = open && rect && createPortal(
    <div
      ref={panelRef}
      id={`${id}-listbox`}
      className="glass-select-menu"
      role="listbox"
      aria-label={ariaLabel}
      style={{ left: rect.left, top: Math.min(rect.bottom + 7, window.innerHeight - 16), width: rect.width, maxHeight: Math.max(120, Math.min(280, window.innerHeight - rect.bottom - 24)) }}
    >
      {options.map((option, index) => (
        <button
          key={`${option.value}-${index}`}
          type="button"
          role="option"
          aria-selected={option.value === String(value)}
          disabled={option.disabled}
          className={`glass-select-option${option.value === String(value) ? ' selected' : ''}${index === active ? ' active' : ''}`}
          onMouseEnter={() => setActive(index)}
          onClick={() => choose(index)}
        >
          {option.label}
        </button>
      ))}
    </div>,
    document.body,
  );

  return (
    <div className="glass-select-wrap" style={style}>
      {name && <input type="hidden" name={name} value={String(value)} />}
      <button
        ref={triggerRef}
        type="button"
        className={`glass-select-trigger ${className}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => { setActive(selectedIndex); setOpen((current) => !current); }}
        onKeyDown={handleKeyDown}
      >
        <span className="glass-select-value">{selected?.label ?? ''}</span>
        <svg className={`glass-select-chevron${open ? ' open' : ''}`} viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
      </button>
      {menu}
    </div>
  );
}
