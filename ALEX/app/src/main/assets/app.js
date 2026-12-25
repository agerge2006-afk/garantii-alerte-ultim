(() => {
  const form = document.getElementById("message-form");
  const input = document.getElementById("message-input");
  const conversation = document.getElementById("conversation");

  function addMessage(role, text) {
    const article = document.createElement("article");
    article.className = "message " + (role === "user" ? "user-message" : "alex-message");

    const sender = document.createElement("span");
    sender.className = "sender";
    sender.textContent = role === "user" ? "TU" : "ALEX";

    const paragraph = document.createElement("p");
    paragraph.textContent = text;

    article.append(sender, paragraph);
    conversation.appendChild(article);
    article.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message) return;

    addMessage("user", message);
    input.value = "";
    addMessage("alex", "Mesaj primit. Conectarea la serviciul AI va fi implementată în etapa următoare.");
    input.focus();
  });

  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 140) + "px";
  });
})();
