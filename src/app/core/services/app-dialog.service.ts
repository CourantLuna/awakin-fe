import { Injectable, signal } from '@angular/core';

export type AppDialogTone = 'danger' | 'warning' | 'primary' | 'success' | 'error' | 'info';

export interface AppConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: AppDialogTone;
}

export interface AppAlertOptions {
  title: string;
  message: string;
  detail?: string;
  buttonLabel?: string;
  tone?: AppDialogTone;
}

export interface ActiveAppDialog {
  kind: 'confirm' | 'alert';
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: AppDialogTone;
  resolve: (result: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class AppDialogService {
  public readonly activeDialog = signal<ActiveAppDialog | null>(null);

  public confirm(options: AppConfirmOptions): Promise<boolean> {
    this.close(false);
    return new Promise<boolean>((resolve) => {
      this.activeDialog.set({
        kind: 'confirm',
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel || 'Confirmar',
        cancelLabel: options.cancelLabel || 'Cancelar',
        tone: options.tone || 'danger',
        resolve,
      });
    });
  }

  public alert(options: AppAlertOptions): Promise<void> {
    this.close(false);
    return new Promise<void>((resolve) => {
      this.activeDialog.set({
        kind: 'alert',
        title: options.title,
        message: options.message,
        detail: options.detail,
        confirmLabel: options.buttonLabel || 'Entendido',
        cancelLabel: '',
        tone: options.tone || 'info',
        resolve: () => resolve(),
      });
    });
  }

  public close(confirmed: boolean): void {
    const current = this.activeDialog();
    if (!current) return;
    this.activeDialog.set(null);
    current.resolve(confirmed);
  }
}
