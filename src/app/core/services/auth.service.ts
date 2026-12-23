// src/app/core/services/auth.service.ts
import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap, catchError, throwError, firstValueFrom, timeout } from 'rxjs';
import { SupabaseClient, Session } from '@supabase/supabase-js'; 
import { supabaseClient } from './supabase.service'; 
import { AthleteService } from './athlete.service';
import { RecipeImageCacheService } from './recipe-image-cache.service';
import { environment } from '../../../environments/environment';

export const LAST_ROUTE_STORAGE_KEY = 'awakin_last_route';
export const PENDING_INVITE_TOKEN_KEY = 'awakin_pending_invite_token';
export const VALID_APP_MODULES = ['intake', 'workout', 'home', 'kin', 'avatar'] as const;

export interface PendingJoinRequestInfo {
  id: string;
  kin_id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  created_at?: string;
  kin?: {
    id?: string;
    team_name?: string;
    team_logo_url?: string | null;
    primary_color?: string;
    head_coach_name?: string | null;
  };
}

export interface AccessStatusResponse {
  exists: boolean;
  is_active: boolean;
  is_instructor?: boolean;
  has_completed_onboarding?: boolean;
  athlete_id?: string | null;
  kin_id?: string | null;
  pending_request?: PendingJoinRequestInfo | null;
}

// Interfaz para el control del Avatar en el ecosistema
export interface AthleteSession {
  token: string;
  isActive?: boolean;
  hasCompletedOnboarding?: boolean;
  kinId?: string | null;
  isInstructor?: boolean;
  avatar: {
    id: string;
    email: string;
    fullName: string;
    photoUrl: string;
    level: number;
    streak: number;
  };
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private athleteService = inject(AthleteService);
  private recipeImageCache = inject(RecipeImageCacheService);
  private supabase: SupabaseClient = supabaseClient; 
  private readonly AUTH_URL = `${environment.apiUrl}/auth`;
  private readonly KIN_URL = `${environment.apiUrl}/kin`;

  #sessionState = signal<AthleteSession | null>(null);
  #isActiveAccount = signal<boolean>(false);
  #hasCompletedOnboarding = signal<boolean>(true);
  #pendingJoinRequest = signal<PendingJoinRequestInfo | null>(null);

  public currentSession = computed(() => this.#sessionState());
  public hasRawSession = computed(() => !!this.#sessionState());
  public isActiveAccount = computed(() => this.#isActiveAccount());
  public hasCompletedOnboarding = computed(() => this.#hasCompletedOnboarding());
  public pendingJoinRequest = computed(() => this.#pendingJoinRequest());
  // Solo autenticado plenamente si tiene sesión Y athletes.is_active === true
  public isAuthenticated = computed(() => !!this.#sessionState() && this.#isActiveAccount());

  private isLoggingOut = false;
  private bootstrappedAthleteId: string | null = null;

  constructor() {
    void this.recipeImageCache.hydrateFromIndexedDb();
    this.hydrateProtocol();
    if (this.#sessionState()) {
      this.verifyCurrentAccountAccess();
      void this.recipeImageCache.warmUpAll();
    }

    // Si el perfil del atleta cargado no tiene kin_id (y no es instructor), bloquear acceso y enviar a /pending-access
    effect(() => {
      const ath = this.athleteService.currentAthlete();
      const sess = this.#sessionState();
      if (!ath || !sess) return;
      if (!ath.kin_id && !this.hasInstructorRole(ath.roles) && sess.isInstructor !== true) {
        if (this.#isActiveAccount()) {
          this.#isActiveAccount.set(false);
          const updatedSession: AthleteSession = { ...sess, isActive: false, kinId: null };
          try {
            localStorage.setItem('awakin_session', JSON.stringify(updatedSession));
          } catch {
            // Ignorar errores de almacenamiento
          }
          this.#sessionState.set(updatedSession);
        }
        const currentPath = typeof window !== 'undefined' ? window.location.pathname : this.router.url;
        if (
          !currentPath.startsWith('/pending-access') &&
          !currentPath.startsWith('/join/') &&
          !currentPath.includes('/login') &&
          !currentPath.includes('/callback')
        ) {
          this.router.navigate(['/pending-access']);
        }
      }
    });
    
    // Escuchar cambios de sesión de Supabase
    this.supabase.auth.onAuthStateChange((event, session) => {
      console.log(`⚡ Supabase auth event: [${event}], hasSession: ${!!session}`);
      if (this.isLoggingOut) {
        return;
      }
      if (event === 'SIGNED_OUT' || !session) {
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (this.#sessionState() && (isOffline || event !== 'SIGNED_OUT')) {
          // Si estamos sin conexión o falló un refresh en segundo plano, conservar la sesión local
          console.warn('📴 Sin conexión o refresh fallido en onAuthStateChange: conservando sesión local.');
          return;
        }
        if (this.#sessionState()) {
          this.clearProtocolState();
        }
      } else if (session) {
        this.syncSessionFromSupabase(session);
      }
    });
  }

  /**
   * Recupera la sesión del LocalStorage al iniciar la app
   */
  private hydrateProtocol(): void {
    const savedSession = localStorage.getItem('awakin_session');
    if (savedSession) {
      try {
        const parsed = JSON.parse(savedSession) as AthleteSession;
        if (parsed && parsed.token && parsed.avatar) {
          const explicitlyNoKin = parsed.kinId === null && parsed.isInstructor !== true;
          this.#sessionState.set(parsed);
          this.#isActiveAccount.set(parsed.isActive === true && !explicitlyNoKin);
          this.#hasCompletedOnboarding.set(parsed.hasCompletedOnboarding !== false);
          return;
        }
      } catch {
        // Formato corrupto
      }
    }
    this.#sessionState.set(null);
    this.#isActiveAccount.set(false);
    this.#hasCompletedOnboarding.set(false);
  }

  /**
   * Login tradicional contra nuestra API Gateway
   */
  public signInWithEmail(email: string, password: string): Observable<AthleteSession> {
    return this.http.post<AthleteSession>(`${this.AUTH_URL}/login`, { email, password }).pipe(
      tap((session) => {
        this.initializeProtocol({ ...session, isActive: false });
        this.verifyCurrentAccountAccess(true);
      }),
      catchError((error) => throwError(() => new Error(error.error?.message || 'Error de autenticación')))
    );
  }

  /**
   * Detecta si la app se abrió dentro de un navegador embebido (WebView de WhatsApp, Instagram,
   * Facebook, TikTok, etc.), donde Google OAuth suele bloquearse en iOS/Android.
   */
  public isInAppBrowser(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    if (/FBAN|FBAV|Instagram|WhatsApp|Line\/|TikTok|BytedanceWebview|Twitter|Snapchat/i.test(ua)) {
      return true;
    }
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      typeof window !== 'undefined' &&
      ((window.navigator as any)?.standalone === true ||
        window.matchMedia?.('(display-mode: standalone)')?.matches === true);
    // WebView genérico de iOS (no es Safari, ni Chrome, ni Firefox, ni PWA instalada)
    if (isIOS && !isStandalone && !/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) {
      return true;
    }
    return false;
  }

  /**
   * Login directo con SDK de Supabase para Google (opcionalmente guardando un token de invitación)
   */
  public async loginWithGoogle(inviteToken?: string): Promise<void> {
    if (inviteToken && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(PENDING_INVITE_TOKEN_KEY, inviteToken.trim());
      } catch {
        // Ignorar si Safari en modo privado / cookies bloqueadas impide escribir localStorage
      }
    }

    const oauthPromise = this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/callback`,
        skipBrowserRedirect: true,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error(
              'El inicio de sesión con Google tardó demasiado en responder. Recarga la página o ábrela directamente en Safari.'
            )
          ),
        10000
      )
    );

    const { data, error } = await Promise.race([oauthPromise, timeoutPromise]);
    if (error) throw error;

    if (!data?.url) {
      throw new Error('No se pudo generar el enlace de autenticación con Google. Intenta de nuevo en Safari.');
    }

    window.location.assign(data.url);
  }

  /**
   * Sincroniza el usuario de Supabase con nuestro modelo interno y verifica athletes.is_active
   */
  private async syncSessionFromSupabase(session: Session): Promise<void> {
    if (this.isLoggingOut) return;
    const sameUser = this.#sessionState()?.avatar?.id === session.user.id;
    const prevActive = sameUser ? this.#isActiveAccount() : false;
    const prevOnboarding = sameUser ? this.#hasCompletedOnboarding() : true;
    const sessionData: AthleteSession = {
      token: session.access_token,
      isActive: prevActive,
      hasCompletedOnboarding: prevOnboarding,
      avatar: {
        id: session.user.id,
        email: session.user.email || '',
        fullName: session.user.user_metadata['full_name'] || 'Atleta',
        photoUrl: session.user.user_metadata['picture'] || 'https://i.pravatar.cc/150',
        level: 1,
        streak: 0
      }
    };
    this.initializeProtocol(sessionData);

    // 1. Si hay un token de invitación pendiente en localStorage, reclamarlo automáticamente
    const pendingToken =
      typeof localStorage !== 'undefined' ? (localStorage.getItem(PENDING_INVITE_TOKEN_KEY) || '').trim() : '';
    if (pendingToken) {
      try {
        await this.claimInviteToken(pendingToken);
      } catch (e) {
        console.warn('No se pudo reclamar invitación automática:', e);
      } finally {
        localStorage.removeItem(PENDING_INVITE_TOKEN_KEY);
      }
    }

    // 2. Verificar estado real de is_active en Supabase/Backend
    await this.verifyCurrentAccountAccess(true);
    // 3. Precargar en segundo plano todas las portadas de recetas en IndexedDB
    void this.recipeImageCache.warmUpAll();
  }

  /**
   * Reclama un token de invitación del Kin para el usuario autenticado actual
   */
  public async claimInviteToken(token: string): Promise<{ status: string; is_active: boolean; kin?: any }> {
    const sess = this.#sessionState();
    if (!sess?.avatar?.id) {
      throw new Error('Debes iniciar sesión primero.');
    }
    const cleanToken = this.extractInviteToken(token);
    const res = await firstValueFrom(
      this.http.post<{ status: string; is_active: boolean; kin?: any }>(
        `${this.KIN_URL}/invites/${encodeURIComponent(cleanToken)}/claim`,
        {
          athlete_id: sess.avatar.id,
          email: sess.avatar.email,
          full_name: sess.avatar.fullName,
          photo_url: sess.avatar.photoUrl,
        }
      )
    );
    await this.verifyCurrentAccountAccess(true);
    return res;
  }

  public async cancelPendingJoinRequest(requestId: string): Promise<void> {
    const sess = this.#sessionState();
    const athleteId = sess?.avatar?.id;
    if (!athleteId) {
      throw new Error('Debes iniciar sesión primero.');
    }
    await firstValueFrom(
      this.http.delete(`${this.KIN_URL}/join-requests/${encodeURIComponent(requestId)}`, {
        params: { athlete_id: athleteId },
      })
    );
    this.#pendingJoinRequest.set(null);
    await this.verifyCurrentAccountAccess(false);
  }

  public extractInviteToken(raw: string): string {
    const trimmed = (raw || '').trim();
    const match = trimmed.match(/\/join\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : trimmed;
  }

  public hasInstructorRole(roles?: string[] | null): boolean {
    if (!Array.isArray(roles)) return false;
    return roles.some((r) =>
      ['INSTRUCTOR', 'ADMINISTRATOR', 'ADMIN', 'COACH', 'HEAD_COACH'].includes(String(r || '').toUpperCase().trim())
    );
  }

  public hasKinOrInstructorAccess(): boolean {
    const sess = this.#sessionState();
    if (sess?.isInstructor === true) return true;
    const ath = this.athleteService.currentAthlete();
    if (ath) {
      return !!ath.kin_id || this.hasInstructorRole(ath.roles);
    }
    if (sess && sess.kinId === null) return false;
    return this.#isActiveAccount();
  }

  /**
   * Consulta en tiempo real si athletes.is_active === true; si es false, bloquea y redirige a /pending-access
   */
  public async verifyCurrentAccountAccess(redirectOnResult: boolean = false): Promise<AccessStatusResponse> {
    const sess = this.#sessionState();
    if (!sess?.avatar?.id && !sess?.avatar?.email) {
      this.#isActiveAccount.set(false);
      return { exists: false, is_active: false, pending_request: null };
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline && sess.isActive === true) {
      const cachedOnboarding = sess.hasCompletedOnboarding !== false;
      this.#isActiveAccount.set(true);
      this.#hasCompletedOnboarding.set(cachedOnboarding);
      return {
        exists: true,
        is_active: true,
        has_completed_onboarding: cachedOnboarding,
        athlete_id: sess.avatar.id,
        pending_request: null,
      };
    }

    let statusRes: AccessStatusResponse = { exists: false, is_active: false, pending_request: null };
    let fetchedFromServer = false;

    try {
      const params: Record<string, string> = {};
      if (sess.avatar.id) params['athlete_id'] = sess.avatar.id;
      if (sess.avatar.email) params['email'] = sess.avatar.email;
      statusRes = await firstValueFrom(
        this.http.get<AccessStatusResponse>(`${this.KIN_URL}/access-status`, { params }).pipe(timeout(6000))
      );
      fetchedFromServer = true;
    } catch {
      // Fallback directo a Supabase si el backend no responde
      try {
        const { data, error } = await this.supabase
          .from('athletes')
          .select('id, is_active, kin_id, roles, has_completed_onboarding')
          .or(`id.eq.${sess.avatar.id},email.eq.${sess.avatar.email}`)
          .limit(1)
          .maybeSingle();
        if (!error) {
          fetchedFromServer = true;
        }
        if (data) {
          const roles = Array.isArray(data.roles)
            ? data.roles.map((r: any) => String(r).toUpperCase().trim())
            : [];
          const isInstructor = roles.some((r: string) =>
            ['INSTRUCTOR', 'ADMINISTRATOR', 'ADMIN', 'COACH', 'HEAD_COACH'].includes(r)
          );
          statusRes = {
            exists: true,
            is_active: (data.is_active === true && !!data.kin_id) || isInstructor,
            is_instructor: isInstructor,
            has_completed_onboarding: data.has_completed_onboarding === true,
            athlete_id: data.id,
            kin_id: data.kin_id,
            pending_request: null,
          };
        }
      } catch {
        fetchedFromServer = false;
      }
    }

    // Si no hubo conexión ni respuesta del servidor, preservar el estado local cacheado solo si tenía Kin o era instructor
    const cachedHasAccess = sess.isActive === true && (sess.kinId !== null || sess.isInstructor === true);
    if (!fetchedFromServer && cachedHasAccess) {
      const cachedOnboarding = sess.hasCompletedOnboarding !== false;
      this.#isActiveAccount.set(true);
      this.#hasCompletedOnboarding.set(cachedOnboarding);
      return {
        exists: true,
        is_active: true,
        is_instructor: sess.isInstructor,
        has_completed_onboarding: cachedOnboarding,
        athlete_id: sess.avatar.id,
        kin_id: sess.kinId,
        pending_request: null,
      };
    }

    const hasKinOrInstructor = !!statusRes.kin_id || statusRes.is_instructor === true;
    const isActive = statusRes.is_active === true && hasKinOrInstructor;
    const hasCompletedOnboarding = statusRes.has_completed_onboarding === true;
    this.#isActiveAccount.set(isActive);
    this.#hasCompletedOnboarding.set(hasCompletedOnboarding);
    this.#pendingJoinRequest.set(statusRes.pending_request || null);

    // Persistir banderas isActive, kinId, isInstructor y hasCompletedOnboarding actualizadas en sesión local
    const updatedSession: AthleteSession = {
      ...sess,
      isActive,
      hasCompletedOnboarding,
      kinId: statusRes.kin_id ?? null,
      isInstructor: statusRes.is_instructor === true,
    };
    localStorage.setItem('awakin_session', JSON.stringify(updatedSession));
    this.#sessionState.set(updatedSession);

    // Precargar inmediatamente perfil completo del atleta, su Kin (colores, logos, banners) y protocolo nutricional
    if (isActive) {
      const resolvedAthleteId = statusRes.athlete_id || sess.avatar.id || sess.avatar.email;
      const currentAth = this.athleteService.currentAthlete();
      const needsLoad =
        !!resolvedAthleteId &&
        (this.bootstrappedAthleteId !== resolvedAthleteId || !currentAth || currentAth.id !== resolvedAthleteId);
      if (needsLoad) {
        this.bootstrappedAthleteId = resolvedAthleteId;
        this.athleteService.loadAthleteProfile(resolvedAthleteId);
      }
    }

    const currentPath = typeof window !== 'undefined' ? window.location.pathname : this.router.url;
    if (!isActive) {
      if (!currentPath.startsWith('/pending-access') && !currentPath.startsWith('/join/')) {
        this.router.navigate(['/pending-access']);
      }
    } else if (!hasCompletedOnboarding) {
      if (!currentPath.startsWith('/onboarding')) {
        this.router.navigate(['/onboarding']);
      }
    } else if (
      redirectOnResult &&
      (currentPath.includes('/login') ||
        currentPath.includes('/callback') ||
        currentPath.startsWith('/pending-access') ||
        currentPath.startsWith('/onboarding') ||
        currentPath.startsWith('/join/') ||
        currentPath === '/' ||
        currentPath === '')
    ) {
      this.router.navigate([this.getLastRoute()]);
    }

    return statusRes;
  }

  /**
   * Marca el onboarding como completado tras guardar en backend, refresca el perfil y entra a la app
   */
  public markOnboardingCompleted(): void {
    this.#hasCompletedOnboarding.set(true);
    const sess = this.#sessionState();
    if (sess) {
      const updated: AthleteSession = { ...sess, isActive: true, hasCompletedOnboarding: true };
      localStorage.setItem('awakin_session', JSON.stringify(updated));
      this.#sessionState.set(updated);
      const id = sess.avatar?.id || sess.avatar?.email;
      if (id) {
        this.bootstrappedAthleteId = id;
        this.athleteService.loadAthleteProfile(id);
      }
    }
    this.router.navigate([this.getLastRoute()]);
  }

  /**
   * Persiste el módulo activo actual para restaurarlo al reabrir la PWA
   */
  public saveLastRoute(url: string): void {
    if (typeof localStorage === 'undefined' || !url) return;
    const cleanUrl = url.split('?')[0].split('#')[0];
    const segment = cleanUrl.split('/').filter(Boolean)[0] || '';
    if ((VALID_APP_MODULES as readonly string[]).includes(segment)) {
      try {
        localStorage.setItem(LAST_ROUTE_STORAGE_KEY, `/${segment}`);
      } catch {
        // Ignorar errores de almacenamiento
      }
    }
  }

  /**
   * Recupera la última ruta válida visitada (por defecto /home)
   */
  public getLastRoute(): string {
    if (typeof localStorage === 'undefined') return '/home';
    try {
      const saved = localStorage.getItem(LAST_ROUTE_STORAGE_KEY) || '';
      const clean = saved.split('?')[0].split('#')[0];
      const segment = clean.split('/').filter(Boolean)[0] || '';
      if ((VALID_APP_MODULES as readonly string[]).includes(segment)) {
        return `/${segment}`;
      }
    } catch {
      // Ignorar errores de lectura
    }
    return '/home';
  }

  /**
   * Logout y limpieza completa de estado (Backend, Supabase y LocalStorage)
   */
  public async logout(): Promise<void> {
    this.isLoggingOut = true;
    try {
      // 1. Notificar al backend si está disponible (no bloqueante)
      this.http.post(`${this.AUTH_URL}/logout`, {}).subscribe({
        error: () => {}
      });
    } catch {}

    try {
      // 2. Cerrar sesión en el SDK de Supabase (elimina token interno de GoTrue en LocalStorage)
      await this.supabase.auth.signOut({ scope: 'local' });
    } catch (e) {
      console.warn('Advertencia en signOut de Supabase:', e);
    } finally {
      // 3. Limpiar estado de protocolo, perfil y caché local
      this.clearProtocolState();
      this.isLoggingOut = false;
    }
  }

  private initializeProtocol(session: AthleteSession): void {
    localStorage.setItem('awakin_session', JSON.stringify(session));
    this.#sessionState.set(session);
  }

  /**
   * Conecta directamente un atleta como usuario autenticado de la app
   */
  public devLoginAthlete(id: string, email: string, fullName: string, photoUrl?: string): void {
    const sessionData: AthleteSession = {
      token: 'dev-token-' + id,
      avatar: {
        id: id,
        email: email,
        fullName: fullName || 'Atleta AWAKIN',
        photoUrl: photoUrl || 'https://i.pravatar.cc/150',
        level: 1,
        streak: 0
      }
    };
    this.initializeProtocol(sessionData);
  }

  private clearProtocolState(): void {
    // 1. Eliminar datos de sesión propios
    localStorage.removeItem('awakin_session');
    localStorage.removeItem('awakin_active_athlete_id');
    localStorage.removeItem('awakin_athlete_profile');
    localStorage.removeItem('awakin_selected_role');

    // 2. Limpiar claves residuales de Supabase Auth en LocalStorage
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('supabase.auth'))) {
          localStorage.removeItem(key);
        }
      }
    } catch (e) {}

    // 3. Limpiar estado reactivo del atleta en memoria
    try {
      this.athleteService.clearActiveAthlete();
    } catch (e) {}

    // 4. Limpiar estado de sesión
    this.#sessionState.set(null);
    this.#isActiveAccount.set(false);
    this.#hasCompletedOnboarding.set(false);
    this.#pendingJoinRequest.set(null);
    this.bootstrappedAthleteId = null;

    // 5. Redirigir a login
    if (!this.router.url.includes('/login')) {
      this.router.navigate(['/login']);
    }
  }
}
