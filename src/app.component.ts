import { Component, OnInit, ChangeDetectionStrategy, signal, inject, effect, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { WeatherService } from './services/weather.service';
import { WeatherData, DailyForecast } from './models/weather.model';
import { finalize } from 'rxjs/operators';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ReactiveFormsModule],
})
export class AppComponent implements OnInit {
  private weatherService = inject(WeatherService);
  private fb = inject(FormBuilder);

  weatherData = signal<WeatherData | null>(null);
  isLoading = signal<boolean>(true);
  error = signal<string | null>(null);
  
  nigerianStates = this.weatherService.getNigerianStates();
  filteredStates = signal<string[]>([]);
  showSuggestions = signal<boolean>(false);

  // State for historical date picker
  selectedPastForecast = signal<DailyForecast | null>(null);
  isFetchingHistory = signal<boolean>(false);
  historyError = signal<string | null>(null);
  maxDate: string;

  searchForm = this.fb.group({
    state: ['', [Validators.required, Validators.minLength(2)]],
  });

  todayForecast = computed(() => {
    const data = this.weatherData();
    if (!data?.forecast || data.forecast.length === 0) return null;
    const todayStr = new Date().toISOString().split('T')[0];
    // Find today, or fallback to the most recent day available in the forecast array
    return data.forecast.find(f => f.date === todayStr) ?? data.forecast[data.forecast.length - 1];
  });

  futureForecast = computed(() => {
    const data = this.weatherData();
    if (!data?.forecast) return [];
    const todayStr = new Date().toISOString().split('T')[0];
    return data.forecast
      .filter(f => f.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date));
  });

  pastForecast = computed(() => {
    const data = this.weatherData();
    if (!data?.forecast) return [];
    const todayStr = new Date().toISOString().split('T')[0];
    return data.forecast
      .filter(f => f.date < todayStr)
      .sort((a, b) => b.date.localeCompare(a.date)); // most recent first
  });

  constructor() {
    this.maxDate = new Date().toISOString().split('T')[0];
    effect(() => {
        const query = this.searchForm.get('state')?.value;
        if (query && query.length > 0) {
            this.filteredStates.set(
                this.nigerianStates.filter(state => state.toLowerCase().includes(query.toLowerCase()))
            );
        } else {
            this.filteredStates.set([]);
        }
    });
  }

  ngOnInit(): void {
    const lastLocation = this.weatherService.getLastLocation();
    if (lastLocation) {
        if(lastLocation.type === 'state') {
            this.fetchWeatherForState(lastLocation.value);
        } else if (lastLocation.type === 'coords') {
            this.fetchWeatherByCoords(lastLocation.value.lat, lastLocation.value.lon);
        }
    } else {
      this.fetchWeatherForState('Adamawa'); // Default to Adamawa
    }
  }

  onSearch(): void {
    if (this.searchForm.invalid) {
      return;
    }
    const state = this.searchForm.value.state!;
    this.fetchWeatherForState(state);
    this.showSuggestions.set(false);
    this.searchForm.reset();
  }
  
  selectSuggestion(state: string): void {
      this.searchForm.get('state')?.setValue(state);
      this.onSearch();
  }

  useCurrentLocation(): void {
    if (navigator.geolocation) {
      this.isLoading.set(true);
      this.error.set(null);
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          this.fetchWeatherByCoords(latitude, longitude);
        },
        (error) => {
          this.error.set('Unable to retrieve your location. Please grant permission or search for a state.');
          this.isLoading.set(false);
        }
      );
    } else {
      this.error.set('Geolocation is not supported by your browser.');
    }
  }

  onSelectPastDate(event: Event): void {
    const input = event.target as HTMLInputElement;
    const date = input.value;
    const location = this.weatherData()?.location;

    if (date && location && location !== 'Current Location') {
      this.isFetchingHistory.set(true);
      this.historyError.set(null);
      this.selectedPastForecast.set(null);
      
      this.weatherService.getHistoricalWeatherForState(location, date)
        .pipe(finalize(() => this.isFetchingHistory.set(false)))
        .subscribe({
          next: data => this.selectedPastForecast.set(data),
          error: err => this.historyError.set(err.message || 'An error occurred')
        });
    }
  }

  clearSelectedPastForecast(): void {
    this.selectedPastForecast.set(null);
    this.historyError.set(null);
    // Also reset the date input value to today
    const dateInput = document.getElementById('past-date-picker') as HTMLInputElement;
    if (dateInput) {
      dateInput.value = this.maxDate;
    }
  }

  private fetchWeatherForState(state: string): void {
    this.isLoading.set(true);
    this.error.set(null);
    this.clearSelectedPastForecast();
    this.weatherService.getWeatherByState(state)
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: data => this.weatherData.set(data),
        error: err => this.error.set(err.message || 'An unknown error occurred.'),
      });
  }

  private fetchWeatherByCoords(lat: number, lon: number): void {
    this.isLoading.set(true);
    this.error.set(null);
    this.clearSelectedPastForecast();
    this.weatherService.getWeatherByCoords(lat, lon)
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe({
        next: data => this.weatherData.set(data),
        error: err => this.error.set(err.message || 'Could not fetch weather for your location.'),
      });
  }

  isToday(dateStr: string): boolean {
    return new Date().toISOString().split('T')[0] === dateStr;
  }

  getWeatherIcon(condition: string): string {
    switch (condition) {
      case 'Sunny':
        return `<svg xmlns="http://www.w3.org/2000/svg" class="h-24 w-24 text-yellow-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM12 20c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-12h2v4h-2zm0 6h2v2h-2z" opacity="0"/><path d="M12 6c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm0 10c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4z"/><circle cx="12" cy="12" r="3"/><path d="M4.22 4.22l1.42 1.42C7.01 4.28 9.37 3.5 12 3.5s4.99.78 6.36 2.14l1.42-1.42C18.1 2.56 15.21 1.5 12 1.5s-6.1.06-7.78 2.72zM19.78 19.78l-1.42-1.42C16.99 19.72 14.63 20.5 12 20.5s-4.99-.78-6.36-2.14l-1.42 1.42C5.9 21.44 8.79 22.5 12 22.5s6.1-1.06 7.78-2.72zM3.5 12c0-2.63.78-4.99 2.14-6.36L4.22 4.22C2.56 5.9 1.5 8.79 1.5 12s1.06 6.1 2.72 7.78l1.42-1.42C4.28 16.99 3.5 14.63 3.5 12zm17 0c0 2.63-.78 4.99-2.14 6.36l1.42 1.42c1.66-1.68 2.72-4.57 2.72-7.78s-1.06-6.1-2.72-7.78l-1.42 1.42c1.36 1.37 2.14 3.73 2.14 6.36z"/></svg>`;
      case 'Partly Cloudy':
        return `<svg xmlns="http://www.w3.org/2000/svg" class="h-24 w-24 text-gray-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12.01 4.01c-4.42 0-8 3.58-8 8s3.58 8 8 8 8-3.58 8-8-3.58-8-8-8zm4.49 11.5c-.2-.2-.48-.3-.77-.3s-.57.1-.77.3l-1.06 1.06-1.06-1.06c-.4-.4-1.14-.4-1.54 0s-.4 1.14 0 1.54l1.06 1.06-1.06 1.06c-.4.4-.4 1.14 0 1.54s1.14.4 1.54 0l1.06-1.06 1.06 1.06c.4.4 1.14.4 1.54 0s.4-1.14 0-1.54l-1.06-1.06 1.06-1.06c.4-.4.4-1.14 0-1.54z" opacity=".3"/><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4c-1.48 0-2.85.43-4.01 1.17l1.46 1.46C10.21 6.23 11.08 6 12 6c3.04 0 5.5 2.46 5.5 5.5 0 .5-.07 1-.19 1.48l1.65 1.65c.34-.9.54-1.87.54-2.88.01-3.3-2.54-6.1-5.85-6.25z"/></svg>`;
      case 'Cloudy':
        return `<svg xmlns="http://www.w3.org/2000/svg" class="h-24 w-24 text-gray-500" viewBox="0 0 24 24" fill="currentColor"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/></svg>`;
      case 'Rainy':
        return `<svg xmlns="http://www.w3.org/2000/svg" class="h-24 w-24 text-blue-400" viewBox="0 0 24 24" fill="currentColor"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM7 19c-1.66 0-3-1.34-3-3s1.34-3 3-3c.75 0 1.41.28 1.94.72.12-.34.25-.67.4-1C8.4 12.3 8 11.22 8 10c0-2.21 1.79-4 4-4s4 1.79 4 4c0 1.22-.4 2.3-.99 3.14.15.33.28.66.4 1 .53-.44 1.19-.72 1.94-.72 1.66 0 3 1.34 3 3s-1.34 3-3 3H7z"/><path d="M11 15.5v-1.5c0-.28.22-.5.5-.5s.5.22.5.5v1.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5zm-4 1c0-.28.22-.5.5-.5s.5.22.5.5v1.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-1.5zm8 0c0-.28.22-.5.5-.5s.5.22.5.5v1.5c0 .28-.22.5-.5.5s-.5-.22-.5-.5v-1.5z"/></svg>`;
      case 'Thunderstorm':
        return `<svg xmlns="http://www.w3.org/2000/svg" class="h-24 w-24 text-purple-400" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 16v-5H9l4-7v5h2l-4 7z"/></svg>`;
      default:
        return ``;
    }
  }
}