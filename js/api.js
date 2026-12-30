// ===================================================================
// All calls to the Apps Script backend
// Always POST, so the session token never appears in a URL
// ===================================================================

const Api = {
  async call(action, extra) {
    if (!/^https:\/\//.test(API_URL)) {
      throw new Error("The system is not connected yet. Put the Apps Script Web App URL in js/config.js.");
    }
    let data;
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ action, token: Session.token() }, extra || {})),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      data = await res.json();
    } catch (e) {
      throw new Error("Cannot reach the server. Check the internet connection and try again.");
    }
    if (data.error) {
      if (data.code === "AUTH") {
        Session.clear();
        location.replace("login.html?expired=1");
      }
      throw new Error(data.error);
    }
    return data;
  },
};
