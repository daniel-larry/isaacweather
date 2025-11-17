import { Injectable, inject } from '@angular/core';
import { Observable, of, delay, throwError, from } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { WeatherData, DailyForecast, WeatherCondition } from '../models/weather.model';
import { LocalStorageService } from './local-storage.service';
import { fetchWeatherApi } from 'openmeteo';

@Injectable({
  providedIn: 'root',
})
export class WeatherService {
  private localStorageService = inject(LocalStorageService);
  private readonly CACHE_KEY_PREFIX = 'weather-data-';
  private readonly CACHE_DURATION_MS = 3 * 60 * 60 * 1000; // 3 hours

  private nigerianStates: string[] = [
    'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
    'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe', 'Imo',
    'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
    'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers',
    'Sokoto', 'Taraba', 'Yobe', 'Zamfara', 'FCT-Abuja'
  ];

  private stateCoordinates: { [state: string]: { lat: number; lon: number } } = {
    'Abia': { lat: 5.42, lon: 7.5 },
    'Adamawa': { lat: 9.33, lon: 12.5 },
    'Akwa Ibom': { lat: 4.83, lon: 7.83 },
    'Anambra': { lat: 6.25, lon: 6.92 },
    'Bauchi': { lat: 10.5, lon: 9.75 },
    'Bayelsa': { lat: 4.75, lon: 6.08 },
    'Benue': { lat: 7.33, lon: 8.75 },
    'Borno': { lat: 11.5, lon: 13.0 },
    'Cross River': { lat: 5.75, lon: 8.5 },
    'Delta': { lat: 5.5, lon: 6.0 },
    'Ebonyi': { lat: 6.25, lon: 8.08 },
    'Edo': { lat: 6.5, lon: 6.0 },
    'Ekiti': { lat: 7.75, lon: 5.33 },
    'Enugu': { lat: 6.5, lon: 7.5 },
    'Gombe': { lat: 10.25, lon: 11.17 },
    'Imo': { lat: 5.5, lon: 7.0 },
    'Jigawa': { lat: 12.0, lon: 9.5 },
    'Kaduna': { lat: 10.5, lon: 7.75 },
    'Kano': { lat: 11.5, lon: 8.5 },
    'Katsina': { lat: 12.5, lon: 7.5 },
    'Kebbi': { lat: 11.5, lon: 4.0 },
    'Kogi': { lat: 7.75, lon: 6.75 },
    'Kwara': { lat: 8.5, lon: 5.0 },
    'Lagos': { lat: 6.5, lon: 3.3 },
    'Nasarawa': { lat: 8.33, lon: 8.25 },
    'Niger': { lat: 10.0, lon: 6.0 },
    'Ogun': { lat: 6.75, lon: 3.5 },
    'Ondo': { lat: 7.17, lon: 5.0 },
    'Osun': { lat: 7.5, lon: 4.5 },
    'Oyo': { lat: 8.0, lon: 4.0 },
    'Plateau': { lat: 9.25, lon: 9.0 },
    'Rivers': { lat: 4.75, lon: 6.83 },
    'Sokoto': { lat: 13.0, lon: 5.0 },
    'Taraba': { lat: 8.0, lon: 10.0 },
    'Yobe': { lat: 12.0, lon: 11.5 },
    'Zamfara': { lat: 12.25, lon: 6.25 },
    'FCT-Abuja': { lat: 9.08, lon: 7.53 }
  };
  
  getNigerianStates(): string[] {
    return this.nigerianStates;
  }

  getWeatherByState(state: string): Observable<WeatherData> {
    const normalizedState = this.normalizeState(state);
    if (!this.nigerianStates.map(s => s.toLowerCase()).includes(normalizedState.toLowerCase())) {
        return throwError(() => new Error(`'${state}' is not a valid Nigerian state.`));
    }
    const coords = this.stateCoordinates[normalizedState];
    if (!coords) {
        return throwError(() => new Error(`Could not find coordinates for '${state}'.`));
    }

    const cacheKey = `${this.CACHE_KEY_PREFIX}${normalizedState}`;
    this.localStorageService.setItem('last-location', {type: 'state', value: normalizedState});
    return this.getAndCacheWeatherData(normalizedState, cacheKey, coords);
  }
  
  getWeatherByCoords(lat: number, lon: number): Observable<WeatherData> {
    const locationName = 'Current Location';
    const cacheKey = `${this.CACHE_KEY_PREFIX}coords-${lat.toFixed(2)}-${lon.toFixed(2)}`;
    this.localStorageService.setItem('last-location', {type: 'coords', value: {lat, lon}});
    return this.getAndCacheWeatherData(locationName, cacheKey, {lat, lon});
  }

  private getAndCacheWeatherData(locationName: string, cacheKey: string, coords: {lat: number, lon: number}): Observable<WeatherData> {
    const cachedData = this.localStorageService.getItem<WeatherData>(cacheKey);

    if (cachedData && (Date.now() - cachedData.updatedAt < this.CACHE_DURATION_MS)) {
        return of(cachedData).pipe(delay(200));
    }
    
    return from(this.fetchRealWeatherData(coords.lat, coords.lon, locationName)).pipe(
        map(newApiData => {
            let finalForecast: DailyForecast[] = newApiData.forecast;

            if (cachedData) {
                const todayStr = new Date().toISOString().split('T')[0];
                const pastForecast = cachedData.forecast.filter(f => f.date < todayStr);
                
                const combined = [...pastForecast, ...newApiData.forecast];
                
                const forecastMap = new Map<string, DailyForecast>();
                combined.forEach(f => forecastMap.set(f.date, f));
                
                finalForecast = Array.from(forecastMap.values()).sort((a, b) => a.date.localeCompare(b.date));
                
                const sevenDaysAgo = new Date();
                sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
                const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];

                finalForecast = finalForecast.filter(f => f.date >= sevenDaysAgoStr);
            }

            const dataToStore: WeatherData = {
                ...newApiData,
                location: locationName,
                forecast: finalForecast,
                updatedAt: Date.now()
            };

            this.localStorageService.setItem(cacheKey, dataToStore);
            return dataToStore;
        }),
        delay(1000), // simulate loading
        catchError(err => {
            console.error('Error fetching weather data from API', err);
            // If API fails, try to return stale cache data if available
            if(cachedData) return of(cachedData);
            return throwError(() => new Error('Could not fetch new weather data.'));
        })
    );
  }

  getLastLocation(): {type: 'state' | 'coords', value: any} | null {
    return this.localStorageService.getItem<{type: 'state' | 'coords', value: any}>('last-location');
  }

  getHistoricalWeatherForState(state: string, date: string): Observable<DailyForecast> {
    const normalizedState = this.normalizeState(state);
     if (!this.nigerianStates.map(s => s.toLowerCase()).includes(normalizedState.toLowerCase())) {
        return throwError(() => new Error(`'${state}' is not a valid Nigerian state.`));
    }
    const coords = this.stateCoordinates[normalizedState];
    if (!coords) {
        return throwError(() => new Error(`Could not find coordinates for '${state}'.`));
    }
    return from(this.fetchHistoricalData(coords.lat, coords.lon, date)).pipe(
        delay(1000),
        catchError(err => {
            console.error('Error fetching historical weather data', err);
            return throwError(() => new Error(`Could not fetch historical data for ${date}.`));
        })
    );
  }

  private async fetchHistoricalData(lat: number, lon: number, date: string): Promise<DailyForecast> {
    const params = {
        latitude: lat,
        longitude: lon,
        start_date: date,
        end_date: date,
        daily: ["weather_code", "temperature_2m_max", "temperature_2m_min", "relative_humidity_2m_mean", "wind_speed_10m_max"],
        timezone: "auto"
    };
    const url = "https://archive-api.open-meteo.com/v1/archive";
    const responses = await fetchWeatherApi(url, params);

    const response = responses[0];
    const utcOffsetSeconds = response.utcOffsetSeconds();
    const daily = response.daily()!;
    const time = new Date((Number(daily.time()) + utcOffsetSeconds) * 1000);
    const weatherCode = daily.variables(0)!.valuesArray()![0];
    const tempMax = daily.variables(1)!.valuesArray()![0];
    const tempMin = daily.variables(2)!.valuesArray()![0];
    const humidity = daily.variables(3)!.valuesArray()![0];
    const windSpeed = daily.variables(4)!.valuesArray()![0];
    
    const high = Math.round(tempMax);
    const low = Math.round(tempMin);

    return {
        date: time.toISOString().split('T')[0],
        dayOfWeek: time.toLocaleDateString('en-US', { weekday: 'short' }),
        temp: Math.round((high + low) / 2),
        high: high,
        low: low,
        condition: this.mapWeatherCodeToCondition(weatherCode),
        humidity: Math.round(humidity),
        windSpeed: Math.round(windSpeed),
    };
  }


  private normalizeState(state: string): string {
    if (!state) return '';
    return state.trim().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
  }
  
  private mapWeatherCodeToCondition(code: number): WeatherCondition {
    if (code === 0) return 'Sunny';
    if (code >= 1 && code <= 3) return 'Partly Cloudy';
    if (code === 45 || code === 48) return 'Cloudy';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Rainy';
    if (code >= 95 && code <= 99) return 'Thunderstorm';
    return 'Cloudy'; // Default for other codes
  }

  private async fetchRealWeatherData(lat: number, lon: number, locationName: string): Promise<Omit<WeatherData, 'updatedAt'>> {
    const params = {
        latitude: lat,
        longitude: lon,
        daily: ["weather_code", "temperature_2m_max", "temperature_2m_min", "relative_humidity_2m_mean", "wind_speed_10m_max"],
        timezone: "auto",
        forecast_days: 7
    };
    const url = "https://api.open-meteo.com/v1/forecast";
    const responses = await fetchWeatherApi(url, params);
    
    const response = responses[0];
    const utcOffsetSeconds = response.utcOffsetSeconds();
    const daily = response.daily()!;

    const range = (start: number, stop: number, step: number) =>
        Array.from({ length: (stop - start) / step }, (_, i) => start + i * step);

    const time = range(Number(daily.time()), Number(daily.timeEnd()), daily.interval()).map(
        (t) => new Date((t + utcOffsetSeconds) * 1000)
    );
    const weatherCode = daily.variables(0)!.valuesArray()!;
    const tempMax = daily.variables(1)!.valuesArray()!;
    const tempMin = daily.variables(2)!.valuesArray()!;
    const humidity = daily.variables(3)!.valuesArray()!;
    const windSpeed = daily.variables(4)!.valuesArray()!;

    const forecast: DailyForecast[] = [];
    for (let i = 0; i < time.length; i++) {
        const date = time[i];
        const high = Math.round(tempMax[i]);
        const low = Math.round(tempMin[i]);

        forecast.push({
            date: date.toISOString().split('T')[0],
            dayOfWeek: date.toLocaleDateString('en-US', { weekday: 'short' }),
            temp: Math.round((high + low) / 2),
            high: high,
            low: low,
            condition: this.mapWeatherCodeToCondition(weatherCode[i]),
            humidity: Math.round(humidity[i]),
            windSpeed: Math.round(windSpeed[i]),
        });
    }

    return {
        location: this.normalizeState(locationName),
        forecast
    };
  }
}