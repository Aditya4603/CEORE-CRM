// Public unsubscribe page (unsubscribe.html?t=<token>). It waits for a click, because
// mail scanners open every link in an email.
const text = document.getElementById("text")!;
const button = document.getElementById("stop") as HTMLButtonElement;

button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/crm_unsubscribe`, {
      method: "POST",
      headers: { apikey: import.meta.env.VITE_SUPABASE_KEY as string, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: new URLSearchParams(location.search).get("t") }),
    });
    if (!res.ok) throw new Error(String(res.status));
    document.querySelector("h1")!.textContent = "You are unsubscribed";
    text.textContent = "This company will not email you again.";
    button.remove();
  } catch {
    text.textContent = "That did not work. Please try again, or reply to the email and ask them to stop.";
    button.disabled = false;
  }
});

export {};
