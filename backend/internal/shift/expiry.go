package shift

import (
	"fmt"
	"time"
)

var moscow = time.FixedZone("MSK", 3*60*60)

func today() string {
	return time.Now().In(moscow).Format(time.DateOnly)
}

func (p Product) expiredOn(date string) bool {
	return p.ExpiresOn != "" && p.ExpiresOn <= date
}

func (s *State) checkPackageExpiry(pack *Package) error {
	date := today()
	for _, line := range pack.Lines {
		for _, product := range s.Draft.Products {
			if product.ID == line.ProductID && product.expiredOn(date) {
				return fmt.Errorf("«%s»: срок годности истёк. Верните пакет на проверку и уберите эту партию", product.Label())
			}
		}
	}
	return nil
}
