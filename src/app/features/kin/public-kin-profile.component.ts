import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { KinService, PublicKinMember, PublicKinProfileResponse } from '../../core/services/kin.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-public-kin-profile',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './public-kin-profile.component.html',
})
export class PublicKinProfileComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly kinService = inject(KinService);
  private readonly authService = inject(AuthService);

  public isLoading = signal<boolean>(true);
  public error = signal<string | null>(null);
  public profile = signal<PublicKinProfileResponse | null>(null);
  public copiedLink = signal<boolean>(false);

  public isLoggedIn = computed(() => this.authService.isAuthenticated());
  public kin = computed(() => this.profile()?.kin || null);
  public coaches = computed<PublicKinMember[]>(() => this.profile()?.coaches || []);
  public athletes = computed<PublicKinMember[]>(() => this.profile()?.athletes || []);
  public stats = computed(() => this.profile()?.stats || null);

  public primaryColor = computed(() => this.kin()?.primary_color || '#FE970A');
  public secondaryColor = computed(() => this.kin()?.secondary_color || '#1E74B2');

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const identifier = params.get('identifier');
      if (!identifier) {
        this.error.set('No se especificó el Team / Kin.');
        this.isLoading.set(false);
        return;
      }
      void this.loadPublicKin(identifier);
    });
  }

  private async loadPublicKin(identifier: string): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    this.profile.set(null);
    try {
      const res = await firstValueFrom(this.kinService.getPublicKinProfile(identifier));
      this.profile.set(res);
    } catch {
      this.error.set('No se encontró este Team / Kin o no está disponible.');
    } finally {
      this.isLoading.set(false);
    }
  }

  public goBack(): void {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      this.location.back();
      return;
    }
    void this.router.navigate([this.isLoggedIn() ? '/home' : '/login']);
  }

  public openAthleteProfile(member: PublicKinMember): void {
    const identifier = member.username || member.id;
    if (!identifier) return;
    void this.router.navigate(['/avatar', identifier]);
  }

  public shareKin(): void {
    const k = this.kin();
    if (!k || typeof window === 'undefined') return;
    const url = `${window.location.origin}/kin/${k.id}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        this.copiedLink.set(true);
        setTimeout(() => this.copiedLink.set(false), 2200);
      })
      .catch(() => {});
  }

  public roleLabel(role: string): string {
    if (role === 'head_coach') return 'Head Coach';
    if (role === 'instructor') return 'Coach';
    return 'Atleta';
  }
}
