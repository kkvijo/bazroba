import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import Home from './pages/Home.jsx';
import Search from './pages/Search.jsx';
import Product from './pages/Product.jsx';
import Cart from './pages/Cart.jsx';
import Checkout from './pages/Checkout.jsx';
import Order from './pages/Order.jsx';
import Simulator from './pages/Simulator.jsx';
import { Login, Register } from './pages/Auth.jsx';
import ListingForm from './pages/ListingForm.jsx';
import Me from './pages/Me.jsx';
import Legal from './pages/Legal.jsx';
import Orders from './pages/Orders.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/pay/simulator/:payId" element={<Simulator />} />
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="product/:id" element={<Product />} />
        <Route path="cart" element={<Cart />} />
        <Route path="checkout" element={<Checkout />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/:id" element={<Order />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="listings/new" element={<ListingForm />} />
        <Route path="listings/:id/edit" element={<ListingForm />} />
        <Route path="me" element={<Me />} />
        <Route path="info/:page" element={<Legal />} />
        <Route path="*" element={<div className="container empty"><h2>გვერდი ვერ მოიძებნა</h2></div>} />
      </Route>
    </Routes>
  );
}
