"use client";

import React from "react";
import { useLoading } from "@/stores/useLoading";
import { signOut } from "@/services/auth";
import { disablePushBeforeSignOut } from "@/lib/push/client";
import { redirect } from "next/navigation";

interface LogoutButtonProps {
  children?: React.ReactNode;
}

export default function LogoutButton({ children }: LogoutButtonProps) {
  const { setIsLoading: setIsLoadingDialog } = useLoading();
  const handleLogout = async () => {
    setIsLoadingDialog(true);
    try {
      // While still signed in: this account's reminders must stop arriving on this device.
      await disablePushBeforeSignOut();
      signOut().then((res) => {
        if (res) {
          setIsLoadingDialog(false);
          redirect("/login");
        }
      });
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="w-full" onClick={handleLogout}>
      {children}
    </div>
  );
}
