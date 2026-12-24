import { name } from "../../site.ts";

export default function StartPage() {
  return <h1 className="text-3xl text-balance"><bdi>{name}</bdi></h1>;
}
