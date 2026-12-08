(() => {
  "use strict";

  const stage = document.querySelector("#page-stage");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  const pointer = matchMedia("(hover: hover) and (pointer: fine)");
  let cleanup = () => {};
  let observedBanner = null;
  let revealAnimation = null;
  const reveal = "IntersectionObserver" in window
    ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        reveal.unobserve(entry.target);
        if (motion.matches) {
          revealAnimation = entry.target.animate(
            [{ opacity: 0.85, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }],
            { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
          );
        }
      });
    }, { threshold: 0.1 })
    : null;

  function setup() {
    cleanup();
    revealAnimation?.cancel();
    revealAnimation = null;
    if (observedBanner) reveal?.unobserve(observedBanner);
    observedBanner = null;
    const hero = stage.querySelector(".page-home > .hero");
    const banner = hero?.nextElementSibling;
    if (!hero || !motion.matches) return;

    if (banner?.classList.contains("glass-panel") && reveal) {
      observedBanner = banner;
      reveal.observe(banner);
    }

    if (!pointer.matches) return;
    const buttons = hero.querySelectorAll(".hero-actions .button");
    const icon = banner?.querySelector(".icon-bubble");
    const reset = () => {
      hero.classList.remove("motion-spotlight");
      hero.style.removeProperty("--spot-x");
      hero.style.removeProperty("--spot-y");
      buttons.forEach(button => button.style.removeProperty("translate"));
      if (icon) icon.style.removeProperty("transform");
    };
    const onHeroMove = event => {
      if (event.pointerType !== "mouse") return;
      const bounds = hero.getBoundingClientRect();
      hero.style.setProperty("--spot-x", `${event.clientX - bounds.left}px`);
      hero.style.setProperty("--spot-y", `${event.clientY - bounds.top}px`);
      hero.classList.add("motion-spotlight");
    };
    const onButtonMove = event => {
      if (event.pointerType !== "mouse") return;
      const button = event.currentTarget;
      const bounds = button.getBoundingClientRect();
      const x = (event.clientX - bounds.left - bounds.width / 2) / bounds.width;
      const y = (event.clientY - bounds.top - bounds.height / 2) / bounds.height;
      button.style.translate = `${x * 4}px ${y * 4}px`;
    };
    const onButtonLeave = event => event.currentTarget.style.removeProperty("translate");
    const onBannerMove = event => {
      if (!icon || event.pointerType !== "mouse") return;
      const bounds = banner.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      icon.style.transform = `perspective(500px) rotateX(${-y * 6}deg) rotateY(${x * 6}deg)`;
    };
    const onBannerLeave = () => icon?.style.removeProperty("transform");
    hero.addEventListener("pointermove", onHeroMove);
    hero.addEventListener("pointerleave", reset);
    buttons.forEach(button => {
      button.addEventListener("pointermove", onButtonMove);
      button.addEventListener("pointerleave", onButtonLeave);
      button.addEventListener("blur", onButtonLeave);
    });
    banner?.addEventListener("pointermove", onBannerMove);
    banner?.addEventListener("pointerleave", onBannerLeave);
    cleanup = () => {
      reset();
      hero.removeEventListener("pointermove", onHeroMove);
      hero.removeEventListener("pointerleave", reset);
      buttons.forEach(button => {
        button.removeEventListener("pointermove", onButtonMove);
        button.removeEventListener("pointerleave", onButtonLeave);
        button.removeEventListener("blur", onButtonLeave);
      });
      banner?.removeEventListener("pointermove", onBannerMove);
      banner?.removeEventListener("pointerleave", onBannerLeave);
    };
  }

  new MutationObserver(setup).observe(stage, { childList: true });
  motion.addEventListener("change", setup);
  pointer.addEventListener("change", setup);
  setup();
})();
