import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LandingPage } from './pages/LandingPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';
import { RestaurantMenuPage } from './pages/RestaurantMenuPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/restora/:restaurantSlug" element={<RestaurantMenuPage />} />
        <Route
          path="/restora/:restaurantSlug/track/:trackingToken"
          element={<OrderTrackingPage />}
        />
        <Route path="/r/:restaurantSlug" element={<RestaurantMenuPage />} />
        <Route
          path="/r/:restaurantSlug/track/:trackingToken"
          element={<OrderTrackingPage />}
        />
        <Route path="/:restaurantSlug" element={<RestaurantMenuPage />} />
        <Route
          path="/:restaurantSlug/track/:trackingToken"
          element={<OrderTrackingPage />}
        />
      </Routes>
    </BrowserRouter>
  );
}
