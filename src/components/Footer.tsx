"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FaFacebookF, FaInstagram, FaYoutube, FaPinterestP, FaTiktok } from "react-icons/fa";

export default function Footer() {
  const [email, setEmail] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    alert(`Subscribed with: ${email}`);
    setEmail("");
  };

  return (
    <footer className="bg-[var(--foreground)] text-white">
      {/*  Top Footer */}
      {/* <div className="max-w-[1400px] mx-auto px-6 py-10 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 md:gap-3 lg:gap-2"> */}

      <div className="max-w-[1400px] mx-auto px-6 py-10 grid grid-cols-2 sm:grid-cols-2 md:grid-cols-5 gap-4 md:gap-3 lg:gap-2">

        {/* Column 1 – Delivery & Returns */}
        <div>
          <h3 className="font-semibold tracking-wide text-sm mb-4 uppercase">
            Delivery & Returns
          </h3>
          <ul className="space-y-2 text-sm">
            <li className="text-gray-400">
              Free UK delivery on orders over £60
            </li>
            {/* Public Guest Order Tracking link --antigravity */}
            <li className="hover:underline cursor-pointer">
              <Link href="/track-order" prefetch={false}>Track Your Order</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/shipping-and-delivery" prefetch={false}>Shipping Information</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/shipping-and-delivery" prefetch={false}>Delivery</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/returns-exchanges" prefetch={false}> Returns & Exchanges </Link>
            </li>

          </ul>
        </div>

        {/* Column 2 – About Us */}
        <div>
          <h3 className="font-semibold tracking-wide text-sm mb-4 uppercase">
            About Us
          </h3>
          <ul className="space-y-2 text-sm">
            <li className="hover:underline cursor-pointer">
              <Link href="/seller/register" prefetch={false}>Become a Seller</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/about" prefetch={false}>Our Story</Link>
            </li>
            {/* <li className="hover:underline cursor-pointer">Visit us</li> */}
            {/* <li className="hover:underline cursor-pointer">Careers</li> */}
            <li className="hover:underline cursor-pointer">
              <Link href="/blogs/journal" prefetch={false}>Blogs</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/loyalty" prefetch={false}>Loyalty</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/charity" prefetch={false}>Charity</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/solidarity-receipts" prefetch={false}>Solidarity Receipts</Link>
            </li>
          </ul>
        </div>

        {/* Column 3 – Customer Care */}
        <div className="md:ml-[-10px] lg:ml-[-20px]">
          <h3 className="font-semibold tracking-wide text-sm mb-4 uppercase">
            Policies
          </h3>
          <ul className="space-y-2 text-sm">
            {/* <li className="hover:underline cursor-pointer">Gift Card</li> */}
            {/* <li className="hover:underline cursor-pointer">Size Guide</li> */}
            {/* <li className="hover:underline cursor-pointer">Care & Repair</li> */}

            <li className="hover:underline cursor-pointer">
              <Link href="/ambassador-terms" prefetch={false}>Ambassador Terms</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/privacy-policy" prefetch={false}>Privacy Policy</Link>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/terms-and-conditions" prefetch={false}>Terms & Conditions</Link>
            </li>

            <li className="hover:underline cursor-pointer">
              <Link href="/cookies-policy" prefetch={false}> Cookies Policy </Link>
            </li>

          </ul>
        </div>

        {/* Column 4 – Get in Touch */}
        <div>
          <h3 className="font-semibold tracking-wide text-sm mb-4 uppercase">
            Get in touch
          </h3>
          <ul className="space-y-3 text-sm">
            {/* <li>
              <p>Call us Mon–Fri 10am–3pm</p>
              <p className="hover:underline cursor-pointer">+44 (0) 203 823 7768</p>
            </li>
            <li>
              <p>Talk to us on WhatsApp</p>
              <p className="hover:underline cursor-pointer">+44 (0) 203 823 7768</p>
            </li> */}
            <li className="hover:underline cursor-pointer">
              <Link href="/contact" prefetch={false}>Contact Us</Link>
            </li>
            <li>
              <p>Email us</p>
              <p className="hover:underline cursor-pointer break-words">
                info@gazaarabia.com
              </p>
            </li>
            <li className="hover:underline cursor-pointer">
              <Link href="/faq" prefetch={false}>Frequently Asked Questions</Link>
            </li>
          </ul>
        </div>

        {/* Column 5 – Join Our Community */}
        {/* <div> */}
        <div className="col-span-2 md:col-span-1">
          <h3 className="font-semibold tracking-wide text-sm mb-4 uppercase">
            Join our community
          </h3>
          <p className="text-sm mb-4 leading-relaxed">
            Exclusive offers and sneak peeks are reserved for those on our mailing list.
          </p>

          {/* Newsletter Form */}
          <form
            onSubmit={handleSubmit}
            className="flex w-full border border-white overflow-hidden mb-6"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ENTER YOUR EMAIL"
              className="flex-1 px-3 py-2 text-sm outline-none bg-transparent placeholder:text-white text-white"
            />
            <button
              type="submit"
              className="bg-white text-black text-sm px-4 py-2 uppercase whitespace-nowrap hover:bg-gray-200 transition"
            >
              Sign Up
            </button>
          </form>

          <div className="flex gap-5 text-lg justify-center">
            <a href="https://www.facebook.com/gazaarabia/" target="_blank" rel="noopener noreferrer">
              <FaFacebookF className="cursor-pointer hover:opacity-70" />
            </a>
            <a href="https://www.instagram.com/gazaarabia/" target="_blank" rel="noopener noreferrer">
              <FaInstagram className="cursor-pointer hover:opacity-70" />
            </a>
            <a href="https://www.tiktok.com/@gazaarabia/" target="_blank" rel="noopener noreferrer">
              <FaTiktok className="cursor-pointer hover:opacity-70" />
            </a>
            <a href="https://www.youtube.com/@GazaArabia_Official" target="_blank" rel="noopener noreferrer">
              <FaYoutube className="cursor-pointer hover:opacity-70" />
            </a>
            <a href="https://uk.pinterest.com/gazaarabia/" target="_blank" rel="noopener noreferrer">
              <FaPinterestP className="cursor-pointer hover:opacity-70" />
            </a>
          </div>
        </div>
      </div>

      {/* Bottom Copyright Row */}
      <div className="border-t border-white/20">
        <div
          suppressHydrationWarning
          className="max-w-[1400px] mx-auto px-6 py-5 flex items-center justify-center text-center text-xs text-white/80"
        >
          &copy; {new Date().getUTCFullYear()} Gazaarabia. All Rights Reserved.
        </div>
      </div>
    </footer >
  );
}
