import { Directive, ElementRef, HostListener, Input, OnInit, inject } from '@angular/core';
import { NgControl } from '@angular/forms';

export type NumericInputMode = 'decimal' | 'integer' | 'reps-range';

@Directive({
  selector: 'input[appNumericOnly]',
  standalone: true,
})
export class NumericOnlyDirective implements OnInit {
  private readonly el = inject(ElementRef<HTMLInputElement>);
  private readonly ngControl = inject(NgControl, { optional: true });

  @Input('appNumericOnly') mode: NumericInputMode | '' = 'decimal';

  private get effectiveMode(): NumericInputMode {
    return this.mode || 'decimal';
  }

  ngOnInit(): void {
    const input = this.el.nativeElement;
    if (!input.getAttribute('inputmode')) {
      input.setAttribute('inputmode', this.effectiveMode === 'decimal' ? 'decimal' : 'numeric');
    }
  }

  @HostListener('keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const allowedKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Escape',
      'Enter',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
    ];
    if (allowedKeys.includes(event.key)) return;

    const m = this.effectiveMode;
    if (/^[0-9]$/.test(event.key)) return;

    if (m === 'decimal' && (event.key === '.' || event.key === ',')) {
      const val = this.el.nativeElement.value || '';
      if (!val.includes('.') && !val.includes(',')) return;
    }

    if (m === 'reps-range' && event.key === '-') {
      const val = this.el.nativeElement.value || '';
      if (val.length > 0 && !val.includes('-')) return;
    }

    event.preventDefault();
  }

  @HostListener('input')
  onInput(): void {
    const input = this.el.nativeElement;
    const raw = input.value ?? '';
    const cleaned = this.sanitize(raw);
    if (cleaned !== raw) {
      input.value = cleaned;
      if (this.ngControl?.control) {
        if (input.type === 'number') {
          this.ngControl.control.setValue(cleaned === '' ? null : Number(cleaned), { emitEvent: true });
        } else {
          this.ngControl.control.setValue(cleaned, { emitEvent: true });
        }
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  @HostListener('paste', ['$event'])
  onPaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') || '';
    const cleaned = this.sanitize(text);
    if (cleaned !== text) {
      event.preventDefault();
      const input = this.el.nativeElement;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const next = this.sanitize(input.value.slice(0, start) + cleaned + input.value.slice(end));
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  private sanitize(val: string): string {
    const m = this.effectiveMode;
    if (m === 'integer') {
      return val.replace(/[^0-9]/g, '');
    }
    if (m === 'reps-range') {
      const stripped = val.replace(/[^0-9-]/g, '');
      const parts = stripped.split('-');
      if (parts.length <= 1) return parts[0];
      return `${parts[0]}-${parts.slice(1).join('')}`;
    }
    const normalized = val.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    const dotIdx = normalized.indexOf('.');
    if (dotIdx === -1) return normalized;
    return normalized.slice(0, dotIdx + 1) + normalized.slice(dotIdx + 1).replace(/\./g, '');
  }
}
