
export interface DailyForecast {
  date: string;
  dayOfWeek: string;
  temp: number;
  high: number;
  low: number;
  condition: WeatherCondition;
  humidity: number;
  windSpeed: number;
}

export interface WeatherData {
  location: string;
  forecast: DailyForecast[];
  updatedAt: number;
}

export type WeatherCondition = 'Sunny' | 'Cloudy' | 'Rainy' | 'Thunderstorm' | 'Partly Cloudy';
