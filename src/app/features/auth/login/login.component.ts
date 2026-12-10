import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent implements OnInit {
  private authService = inject(AuthService);
  private router = inject(Router);

  googleLoading = signal<boolean>(false);
  isInAppBrowser = signal<boolean>(this.authService.isInAppBrowser());
  copiedLoginUrl = signal<boolean>(false);
  errorMessage = signal<string>('');
  currentYear = new Date().getFullYear();

  public readonly instructorBaseUrl =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:4201'
      : 'https://instructor.awakin.app';

  public readonly instructorLoginUrl = `${this.instructorBaseUrl}/login`;
  public readonly instructorApplyUrl = `${this.instructorBaseUrl}/apply`;

  public readonly moduleIcons = [
    { src: 'icons/intake-active.png', alt: 'Intake' },
    { src: 'icons/workout-active.png', alt: 'Workout' },
    { src: 'icons/home-active.png', alt: 'Awakin' },
    { src: 'icons/kin-active.png', alt: 'Kin' },
    { src: 'icons/avatar-active.png', alt: 'Avatar' },
  ];

  ngOnInit(): void {
    // Si ya existe sesión activa, redirigir de inmediato a la última ruta activa
    if (this.authService.isAuthenticated()) {
      this.router.navigate([this.authService.getLastRoute()]);
    }
  }

  /**
   * Dispara el flujo OAuth con Google (protegido contra bloqueos de iOS/WebView/cookies)
   */
  async initiateGoogleHandshake(): Promise<void> {
    if (this.googleLoading()) return;

    this.errorMessage.set('');
    this.googleLoading.set(true);

    try {
      localStorage.setItem('awakin_selected_role', 'ATHLETE');
    } catch {
      // Continuar incluso si Safari en modo privado o cookies bloqueadas rechaza localStorage
    }

    try {
      await this.authService.loginWithGoogle();
    } catch (err: any) {
      console.error('Error iniciando sesión con Google:', err);
      const rawMsg = typeof err?.message === 'string' ? err.message.trim() : '';
      if (this.isInAppBrowser()) {
        this.errorMessage.set(
          'Google bloquea el inicio de sesión dentro de navegadores internos (WhatsApp, Instagram, etc.). Copia el enlace y ábrelo en Safari.'
        );
      } else {
        this.errorMessage.set(
          rawMsg ||
            'No se pudo iniciar sesión con Google. Verifica tu conexión, desactiva "Bloquear todas las cookies" en Safari o intenta abrir el enlace en Safari.'
        );
      }
      this.googleLoading.set(false);
    }
  }

  async copyLoginUrl(): Promise<void> {
    if (typeof window === 'undefined' || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      this.copiedLoginUrl.set(true);
      setTimeout(() => this.copiedLoginUrl.set(false), 2500);
    } catch {
      // Ignorar si el WebView no permite acceso al portapapeles
    }
  }
}
